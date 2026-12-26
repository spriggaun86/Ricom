import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { decryptDerivToken } from "../_shared/derivVault.ts";
import { isDemoSocketUrl, parseOrderRequest, pickDemoAccount, settledProfit } from "../_shared/demoTrade.ts";

const API = "https://api.derivws.com/trading/v1/options/accounts";

const extraOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",").map((value) => value.trim()).filter((value) => value.startsWith("https://"));
const allowedOrigin = (origin: string) =>
  origin === "https://ricom.mrcarguy254.workers.dev" ||
  origin === "http://localhost:5173" ||
  origin === "http://localhost:3000" ||
  extraOrigins.includes(origin);

type Message = Record<string, any>;

async function openSocket(token: string, accountId: string) {
  const response = await fetch(`${API}/${accountId}/otp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  });
  const url = response.ok ? (await response.json())?.data?.url : null;
  if (!isDemoSocketUrl(url)) throw new Error("No demo socket");
  const socket = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { socket.close(); reject(new Error("Socket timeout")); }, 10000);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error("Socket error")); };
  });
  return socket;
}

let requestCounter = 0;
function ask(socket: WebSocket, payload: Message): Promise<Message> {
  const req_id = ++requestCounter;
  return new Promise((resolve, reject) => {
    const finish = (action: () => void) => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      action();
    };
    const onMessage = (event: MessageEvent) => {
      let message: Message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.req_id === req_id) finish(() => resolve(message));
    };
    const onClose = () => finish(() => reject(new Error("Socket closed")));
    const timer = setTimeout(() => finish(() => reject(new Error("Request timeout"))), 10000);
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose);
    socket.send(JSON.stringify({ ...payload, req_id }));
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!allowedOrigin(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let socket: WebSocket | null = null;
  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Sign in first." }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const encryptionKey = Deno.env.get("RICOM_DERIV_TOKEN_ENCRYPTION_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !encryptionKey) return json({ error: "Demo trading is not configured." }, 503);

    const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !user) return json({ error: "Your Ricom session is invalid or expired." }, 401);

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const raw = await req.text();
    if (raw.length > 2000) return json({ error: "Request is too large." }, 413);
    let body: Message;
    try { body = JSON.parse(raw) ?? {}; } catch { return json({ error: "Invalid JSON body." }, 400); }
    const enabled = Deno.env.get("RICOM_DEMO_TRADING_ENABLED") === "true";

    if (body.action === "stop" || body.action === "resume") {
      const { error } = await admin.from("deriv_demo_controls").upsert({
        user_id: user.id, stopped: body.action === "stop", updated_at: new Date().toISOString(),
      });
      if (error) return json({ error: "Could not change the emergency stop." }, 503);
      return json({ stopped: body.action === "stop" });
    }
    if (body.action !== "status" && body.action !== "place") return json({ error: "Unknown action." }, 400);

    const openDemoSocket = async () => {
      const { data: vault } = await admin.from("deriv_oauth_vault")
        .select("encrypted_access_token,encryption_iv,token_expires_at").eq("user_id", user.id).maybeSingle();
      if (!vault || Date.parse(vault.token_expires_at) < Date.now() + 60000) throw new Error("Reconnect Deriv");
      const keyBytes = Uint8Array.from(atob(encryptionKey), (character) => character.charCodeAt(0));
      const token = await decryptDerivToken(vault.encrypted_access_token, vault.encryption_iv, user.id, keyBytes);
      const response = await fetch(API, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
      const account = response.ok ? pickDemoAccount(await response.json()) : null;
      if (!account) throw new Error("No demo account");
      return { socket: await openSocket(token, account.accountId), account };
    };

    if (body.action === "status") {
      const { data: open } = await admin.from("deriv_demo_orders")
        .select("id,contract_id").eq("user_id", user.id).eq("status", "open").maybeSingle();
      if (open?.contract_id) {
        try {
          socket = (await openDemoSocket()).socket;
          const reply = await ask(socket, { proposal_open_contract: 1, contract_id: Number(open.contract_id) });
          const profit = settledProfit(reply.proposal_open_contract);
          if (profit !== null) await admin.from("deriv_demo_orders").update({ status: "settled", profit }).eq("id", open.id);
        } catch {
          console.warn("Could not refresh the open demo contract");
        }
      }
      const [orders, control] = await Promise.all([
        admin.from("deriv_demo_orders").select("id,symbol,direction,stake,status,profit,created_at")
          .eq("user_id", user.id).order("created_at", { ascending: false }).limit(10),
        admin.from("deriv_demo_controls").select("stopped").eq("user_id", user.id).maybeSingle(),
      ]);
      if (orders.error || control.error) return json({ error: "Demo trading tables are not available." }, 503);
      return json({ enabled, stopped: control.data?.stopped === true, orders: orders.data });
    }

    if (!enabled) return json({ error: "Demo trading is switched off by the administrator." }, 403);
    const order = parseOrderRequest(body);
    if ("error" in order) return json({ error: order.error }, 400);

    const connection = await openDemoSocket();
    socket = connection.socket;
    if (order.stake > connection.account.balance) return json({ error: "Demo balance is too low." }, 409);

    const { data: reserved, error: reserveError } = await admin.rpc("reserve_deriv_demo_order", {
      p_user_id: user.id, p_request_id: order.requestId, p_symbol: order.symbol,
      p_direction: order.direction, p_stake: order.stake, p_duration: order.durationSeconds,
    });
    if (reserveError) return json({ error: "Could not check the trading limits." }, 503);
    if (!reserved?.orderId) return json({ error: reserved?.reason ?? "Order blocked." }, 409);
    const save = (changes: Message) => admin.from("deriv_demo_orders").update(changes).eq("id", reserved.orderId);

    let buySent = false;
    try {
      const quote = await ask(socket, {
        proposal: 1, amount: order.stake, basis: "stake", currency: connection.account.currency,
        contract_type: order.direction === "rise" ? "CALL" : "PUT",
        duration: order.durationSeconds, duration_unit: "s", underlying_symbol: order.symbol,
      });
      // Re-check the emergency stop immediately before spending.
      const { data: control, error: controlError } = await admin.from("deriv_demo_controls")
        .select("stopped").eq("user_id", user.id).maybeSingle();
      if (quote.error || !quote.proposal?.id || controlError || control?.stopped) {
        await save({ status: "rejected" });
        return json({ error: control?.stopped ? "Emergency stop is on." : "Deriv did not quote this contract." }, 409);
      }
      buySent = true;
      const reply = await ask(socket, { buy: quote.proposal.id, price: order.stake });
      if (reply.error) {
        await save({ status: "rejected" });
        return json({ error: "Deriv rejected the demo order." }, 409);
      }
      if (!reply.buy?.contract_id) throw new Error("Unclear buy reply");
      await save({ status: "open", contract_id: reply.buy.contract_id });
      return json({ placed: true, contractId: reply.buy.contract_id });
    } catch {
      await save({ status: buySent ? "unknown" : "rejected" });
      return json({ error: buySent
        ? "Deriv did not confirm the order. New orders are paused; check your demo account."
        : "Could not reach Deriv. No order was sent." }, 502);
    }
  } catch (error) {
    console.error("deriv-demo-trade failed", error instanceof Error ? error.name : "unknown error");
    return json({ error: "Demo trading is unavailable. Check that Deriv is connected with a demo account." }, 500);
  } finally {
    socket?.close();
  }
});
