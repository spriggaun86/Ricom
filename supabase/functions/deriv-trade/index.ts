// Admin-only manual Rise/Fall trading with the owner's Deriv Personal Access Token.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const API = "https://api.derivws.com/trading/v1/options/accounts";
type Json = Record<string, any>;

const origins = [
  "https://ricom.mrcarguy254.workers.dev", "http://localhost:5173",
  ...(Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((v) => v.trim()).filter(Boolean),
];
const env = (name: string) => (Deno.env.get(name) ?? "").trim();
const limit = (name: string, fallback: number) => {
  const value = Number(env(name) || fallback);
  return Number.isFinite(value) && value > 0 ? value : 0; // a bad value blocks trading
};

class Refused extends Error {}

async function rest(url: string, method = "GET"): Promise<Json> {
  const res = await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + env("DERIV_PAT"), "Deriv-App-ID": env("DERIV_APP_ID") },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.errors?.[0]?.message;
    throw new Refused("Deriv refused the request (" + res.status + (detail ? ": " + String(detail).slice(0, 160) : "") + ").");
  }
  return await res.json();
}

async function accounts() {
  const body = await rest(API);
  const rows: Json[] = Array.isArray(body.data) ? body.data : body.data?.accounts ?? [];
  return rows.filter((r) => r.status !== "inactive").map((r) => ({
    id: String(r.account_id ?? r.id ?? ""),
    mode: r.account_type === "demo" ? "demo" : r.account_type === "real" ? "real" : "unknown",
    currency: String(r.currency ?? ""),
    balance: Number(r.balance),
  })).filter((a) => a.id && a.mode !== "unknown");
}

// Opens a single-use authenticated socket for one account.
async function connect(accountId: string, mode: string) {
  const body = await rest(API + "/" + encodeURIComponent(accountId) + "/otp", "POST");
  const url = new URL(String(body.data?.url));
  if (url.protocol !== "wss:" || url.hostname !== "api.derivws.com" || !url.pathname.endsWith("/ws/" + mode)) {
    throw new Refused("Deriv returned a connection that does not match the account type.");
  }
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Refused("Deriv connection timed out.")), 10000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Refused("Deriv connection failed.")); };
  });
  let reqId = 0;
  const call = (payload: Json) => new Promise<Json>((resolve, reject) => {
    const req_id = ++reqId;
    const timer = setTimeout(() => reject(new Error("timeout")), 10000);
    ws.addEventListener("message", function onMessage(event) {
      const message = JSON.parse(event.data);
      if (message.req_id !== req_id) return;
      clearTimeout(timer);
      ws.removeEventListener("message", onMessage);
      if (message.error) reject(new Refused(String(message.error.message)));
      else resolve(message);
    });
    ws.send(JSON.stringify({ ...payload, req_id }));
  });
  return { call, close: () => ws.close() };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!origins.includes(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    const userClient = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
      auth: { persistSession: false }, global: { headers: { Authorization: authorization } },
    });
    const { data: { user } } = await userClient.auth.getUser(authorization.replace(/^Bearer /, ""));
    if (!user) return reply({ error: "Sign in first." }, 401);
    const { data: isAdmin } = await userClient.rpc("is_ricom_admin");
    if (isAdmin !== true) return reply({ error: "Not allowed." }, 403);
    const missing = ["DERIV_OWNER_USER_ID", "DERIV_PAT", "DERIV_APP_ID"].filter((name) => !env(name));
    if (missing.length) return reply({ error: "Missing Supabase secret: " + missing.join(", ") }, 503);
    // The token belongs to one person, so an admin role alone is not enough.
    if (user.id !== env("DERIV_OWNER_USER_ID")) return reply({ error: "This admin account is not the trading owner." }, 403);

    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const input: Json = await req.json();
    const tradingOn = env("DERIV_TRADING_ENABLED").toLowerCase() === "true";
    const liveOn = env("DERIV_LIVE_ENABLED").toLowerCase() === "true";
    const maxStake = limit("DERIV_MAX_STAKE", 1);
    const maxDailyLoss = limit("DERIV_MAX_DAILY_LOSS", 5);

    if (input.action === "status") {
      let list: Awaited<ReturnType<typeof accounts>> = [];
      let problem = "";
      try {
        list = await accounts();
        if (!list.length) problem = "Deriv returned no Options accounts for this token.";
      } catch (error) {
        problem = error instanceof Refused ? error.message : "Could not reach Deriv.";
      }
      if (problem) console.warn("deriv-trade status:", problem);
      // Settle open trades so the loss limit and history are current.
      const { data: open } = await db.from("deriv_trades").select("id,account_id,mode,contract_id")
        .eq("user_id", user.id).eq("status", "open").limit(10);
      for (const trade of open ?? []) {
        try {
          const socket = await connect(trade.account_id, trade.mode);
          try {
            const c = (await socket.call({ proposal_open_contract: 1, contract_id: trade.contract_id })).proposal_open_contract;
            if (c?.is_sold && Number.isFinite(Number(c.profit))) {
              await db.from("deriv_trades").update({ status: "settled", profit: Number(c.profit) }).eq("id", trade.id);
            }
          } finally { socket.close(); }
        } catch { /* stays open and keeps counting against the limit */ }
      }
      const { data: trades } = await db.from("deriv_trades")
        .select("id,mode,symbol,contract_type,stake,status,profit,note,created_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(20);
      return reply({ accounts: list, trades: trades ?? [], tradingOn, liveOn, maxStake, maxDailyLoss, problem });
    }

    if (input.action !== "quote" && input.action !== "buy") return reply({ error: "Unknown action." }, 400);
    if (!tradingOn) return reply({ error: "Trading is switched off." }, 403);
    const account = (await accounts()).find((a) => a.id === input.accountId);
    if (!account) return reply({ error: "Unknown Deriv account." }, 400);
    if (account.mode === "real" && !liveOn) return reply({ error: "Live trading is switched off." }, 403);
    const { symbol, contractType, stake, duration, durationUnit } = input;
    if (!/^[A-Za-z0-9_]{2,30}$/.test(symbol) || !["CALL", "PUT"].includes(contractType) ||
        typeof stake !== "number" || !(stake > 0) || stake > maxStake || Math.round(stake * 100) / 100 !== stake ||
        !Number.isInteger(duration) || duration < 1 || duration > 60 || !["t", "m"].includes(durationUnit)) {
      return reply({ error: "Check the trade details. Maximum stake is " + maxStake + "." }, 400);
    }

    const socket = await connect(account.id, account.mode);
    try {
      const quote = (await socket.call({
        proposal: 1, amount: stake, basis: "stake", contract_type: contractType, currency: account.currency,
        duration, duration_unit: durationUnit, underlying_symbol: symbol,
      })).proposal;
      const payout = Number(quote?.payout), price = Number(quote?.ask_price);
      if (!quote?.id || !(price > 0) || price > stake || !(payout > price)) throw new Refused("Deriv returned an unusable quote.");
      if (input.action === "quote") return reply({ payout, price, currency: account.currency });

      if (account.mode === "real" && input.confirm !== "LIVE") return reply({ error: "Type LIVE to confirm a real-money trade." }, 400);
      if (typeof input.minPayout !== "number" || payout < input.minPayout) {
        return reply({ error: "The price changed. Get a new quote." }, 409);
      }
      const { data: tradeId, error } = await db.rpc("reserve_deriv_trade", {
        p_user: user.id, p_request: input.requestId, p_mode: account.mode, p_account: account.id,
        p_symbol: symbol, p_type: contractType, p_stake: stake, p_max_daily_loss: maxDailyLoss,
      });
      if (error) {
        return reply({ error: error.message.includes("daily_loss_limit")
          ? "Daily loss limit reached." : "This trade could not be recorded, so it was not sent." }, 409);
      }
      try {
        const bought = (await socket.call({ buy: quote.id, price })).buy;
        if (!bought?.contract_id) throw new Error("no contract id");
        const saved = await db.from("deriv_trades").update({ status: "open", contract_id: bought.contract_id }).eq("id", tradeId);
        if (saved.error) console.error("trade bought but not saved", bought.contract_id);
        return reply({ ok: true, contractId: bought.contract_id });
      } catch (cause) {
        // A Deriv error means no purchase. Anything else leaves the outcome unknown: never retry.
        const rejected = cause instanceof Refused;
        await db.from("deriv_trades").update({
          status: rejected ? "rejected" : "unknown",
          note: rejected ? cause.message.slice(0, 200) : "Check this trade in Deriv",
        }).eq("id", tradeId);
        return reply({ error: rejected ? cause.message : "No reply from Deriv. Check your Deriv account before trading again." }, 502);
      }
    } finally { socket.close(); }
  } catch (error) {
    if (error instanceof Refused) {
      console.warn("deriv-trade refused:", error.message);
      return reply({ error: error.message }, 502);
    }
    console.error("deriv-trade failed", error instanceof Error ? error.name : "unknown");
    return reply({ error: "Deriv trading request failed." }, 500);
  }
});
