// Customer-scoped Deriv trading. Every request uses the authenticated user's encrypted OAuth token.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { decryptDerivToken } from "../_shared/derivVault.ts";

const API = "https://api.derivws.com/trading/v1/options/accounts";
type Json = Record<string, any>;
const origins = [
  "https://ricom.mrcarguy254.workers.dev", "http://localhost:5173", "http://localhost:3000",
  ...(Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((v) => v.trim()).filter(Boolean),
];
const env = (name: string) => (Deno.env.get(name) ?? "").trim();
const limit = (name: string, fallback: number) => {
  const value = Number(env(name) || fallback);
  return Number.isFinite(value) && value > 0 ? value : 0;
};
const decodeKey = (value: string) => {
  const normalized = value.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
};
class Refused extends Error {}

async function rest(token: string, url: string, method = "GET"): Promise<Json> {
  const res = await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + token, "Deriv-App-ID": env("DERIV_OAUTH_CLIENT_ID"), Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.errors?.[0]?.message;
    if (res.status === 401 || res.status === 403) throw new Refused("Your Deriv authorization is expired or missing trade permission. Reconnect your Deriv account and approve trading access.");
    throw new Refused("Deriv could not complete the request. Check your account and try again.");
  }
  return await res.json();
}

async function accounts(token: string) {
  const body = await rest(token, API);
  const rows: Json[] = Array.isArray(body.data) ? body.data : body.data?.accounts ?? [];
  return rows.filter((r) => r.status !== "inactive").map((r) => ({
    id: String(r.account_id ?? r.id ?? ""),
    mode: r.account_type === "demo" ? "demo" : r.account_type === "real" ? "real" : "unknown",
    currency: String(r.currency ?? ""),
    balance: Number(r.balance),
  })).filter((a) => a.id && a.mode !== "unknown");
}

async function connect(token: string, accountId: string, mode: string) {
  const body = await rest(token, API + "/" + encodeURIComponent(accountId) + "/otp", "POST");
  const url = new URL(String(body.data?.url));
  if (url.protocol !== "wss:" || url.hostname !== "api.derivws.com" || !url.pathname.endsWith("/ws/" + mode)) {
    throw new Refused("Deriv returned a connection that does not match the selected account type.");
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
      let message: Json;
      try { message = JSON.parse(event.data); } catch { return; }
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
    if (!authorization.startsWith("Bearer ")) return reply({ error: "Sign in first." }, 401);
    const supabaseUrl = env("SUPABASE_URL"), anonKey = env("SUPABASE_ANON_KEY");
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY"), encryptionKey = env("RICOM_DERIV_TOKEN_ENCRYPTION_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey || !encryptionKey || !env("DERIV_OAUTH_CLIENT_ID")) return reply({ error: "Deriv trading is temporarily unavailable. Please try again later." }, 503);
    let key: Uint8Array | null = null;
    try { key = decodeKey(encryptionKey); } catch { /* reported below */ }
    if (key?.length !== 32) {
      console.error("Deriv token encryption key is not a Base64-encoded 32-byte key");
      return reply({ error: "Deriv trading is temporarily unavailable. Please contact support." }, 503);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(authorization.slice(7));
    if (authError || !user) return reply({ error: "Your Ricom session is invalid or expired." }, 401);

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const input: Json = await req.json();
    const { data: vault, error: vaultError } = await db.from("deriv_oauth_vault")
      .select("encrypted_access_token,encryption_iv,token_expires_at")
      .eq("user_id", user.id).maybeSingle();
    if (vaultError) return reply({ error: "Could not load your secure Deriv authorization." }, 503);
    if (!vault && input.action === "status") {
      return reply({ connected: false, accounts: [], trades: [], tradingOn: env("DERIV_TRADING_ENABLED").toLowerCase() === "true",
        liveOn: env("DERIV_LIVE_ENABLED").toLowerCase() === "true", maxStake: limit("DERIV_MAX_STAKE", 1),
        maxDailyLoss: limit("DERIV_MAX_DAILY_LOSS", 5), maxDailyTrades: Math.min(100, Math.floor(limit("DERIV_MAX_DAILY_TRADES", 20))), tradingEnabled: false });
    }
    if (!vault) return reply({ error: "Connect your own Deriv account before using the trading desk." }, 409);
    const expires = Date.parse(String(vault.token_expires_at ?? ""));
    if (!Number.isFinite(expires) || expires <= Date.now() + 60000) return reply({ error: "Your Deriv authorization has expired. Reconnect your account." }, 401);

    let token: string;
    try {
      token = await decryptDerivToken(String(vault.encrypted_access_token), String(vault.encryption_iv), user.id, key);
    } catch {
      console.error("Deriv token decryption failed for authenticated customer");
      return reply({ error: "Could not securely read your Deriv authorization. Reconnect your account." }, 503);
    }

    const tradingOn = env("DERIV_TRADING_ENABLED").toLowerCase() === "true";
    const liveOn = env("DERIV_LIVE_ENABLED").toLowerCase() === "true";
    const maxStake = limit("DERIV_MAX_STAKE", 1);
    const maxDailyLoss = limit("DERIV_MAX_DAILY_LOSS", 5);
    const maxDailyTrades = Math.min(100, Math.floor(limit("DERIV_MAX_DAILY_TRADES", 20)));
    if (input.action !== "status" && input.action !== "quote" && input.action !== "buy") return reply({ error: "Unknown action." }, 400);

    let list: Awaited<ReturnType<typeof accounts>>;
    if (input.action === "status") {
      const [accountResult, openResult] = await Promise.all([
        accounts(token).then(value => ({ value })).catch(() => ({ value: null })),
        db.from("deriv_trades").select("id,account_id,mode,contract_id")
          .eq("user_id", user.id).eq("status", "open").limit(10),
      ]);
      if (!accountResult.value) return reply({ error: "Could not verify your Deriv accounts. Please try again." }, 403);
      list = accountResult.value;
      const open = openResult.data;
      // Reuse one authenticated Deriv WebSocket per account instead of creating
      // a new OTP + WebSocket handshake for every unsettled contract.
      const byAccount = new Map<string, Json[]>();
      for (const trade of open ?? []) {
        const key = String(trade.account_id);
        byAccount.set(key, [...(byAccount.get(key) ?? []), trade]);
      }
      await Promise.all([...byAccount.entries()].map(async ([accountId, tradesForAccount]) => {
        const mode = String(tradesForAccount[0]?.mode ?? "demo");
        try {
          const socket = await connect(token, accountId, mode);
          try {
            const checks = await Promise.all(tradesForAccount.map(async (trade) => {
              try {
                const c = (await socket.call({ proposal_open_contract: 1, contract_id: trade.contract_id })).proposal_open_contract;
                if (c?.is_sold && Number.isFinite(Number(c.profit))) {
                  return db.from("deriv_trades").update({ status: "settled", profit: Number(c.profit) })
                    .eq("id", trade.id).eq("user_id", user.id);
                }
              } catch { /* leave unresolved contracts open */ }
              return null;
            }));
            await Promise.all(checks.filter(Boolean));
          } finally { socket.close(); }
        } catch { /* unresolved contracts remain open and count against the loss guard */ }
      }));
      const { data: trades } = await db.from("deriv_trades")
        .select("id,mode,symbol,contract_type,stake,status,profit,note,created_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(20);
      return reply({ accounts: list, trades: trades ?? [], tradingOn, liveOn, maxStake, maxDailyLoss, maxDailyTrades, tradingEnabled: false });
    }

    // Account verification and admin-role lookup are independent network calls.
    // Run them together so trade setup doesn't pay their latencies sequentially.
    const [accountResult, roleResult] = await Promise.all([
      accounts(token).then(value => ({ value })).catch(() => ({ value: null })),
      userClient.rpc("is_ricom_admin"),
    ]);
    if (!accountResult.value) return reply({ error: "Could not verify your Deriv accounts. Please try again." }, 403);
    list = accountResult.value;
    const { data: isAdmin, error: roleError } = roleResult;
    if (roleError) return reply({ error: "Could not verify Ricom account permissions." }, 503);
    if (!isAdmin) {
      const { data: plan, error: planError } = await db.from("subscriptions")
        .select("plan_code,status,current_period_end")
        .eq("user_id", user.id).maybeSingle();
      const end = plan?.current_period_end ? Date.parse(plan.current_period_end) : null;
      if (planError || !plan || plan.plan_code !== "pro" || plan.status !== "active" ||
          (end !== null && (!Number.isFinite(end) || end <= Date.now()))) {
        return reply({ error: "An active Ricom Pro subscription is required for Deriv trading." }, 403);
      }
    }
    if (!tradingOn) return reply({ error: "Trading is switched off by Ricom's safety controls." }, 403);
    const account = list.find((a) => a.id === input.accountId);
    if (!account) return reply({ error: "That Deriv account is not connected to your Ricom profile." }, 403);
    if (account.mode === "real" && !liveOn) return reply({ error: "Live trading is switched off. Use a demo account." }, 403);
    if (input.automated === true && account.mode !== "demo") return reply({ error: "Automated execution is restricted to Deriv demo accounts." }, 403);
    const { symbol, contractType, stake, duration, durationUnit, barrier } = input;
    if (!/^[A-Za-z0-9_]{2,30}$/.test(symbol) || !["CALL", "PUT"].includes(contractType) ||
        typeof stake !== "number" || !(stake > 0) || stake > maxStake || Math.round(stake * 100) / 100 !== stake ||
        !Number.isInteger(duration) || duration < 1 || duration > 60 || !["t", "m"].includes(durationUnit) ||
        (barrier !== undefined && (typeof barrier !== "string" || !/^[+-](?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)$/.test(barrier)))) {
      return reply({ error: "Check the trade details. Maximum stake is " + maxStake + "." }, 400);
    }

    const socket = await connect(token, account.id, account.mode);
    try {
      const quote = (await socket.call({
        proposal: 1, amount: stake, basis: "stake", contract_type: contractType, currency: account.currency,
        duration, duration_unit: durationUnit, underlying_symbol: symbol,
        ...(typeof barrier === "string" ? { barrier } : {}),
      })).proposal;
      const payout = Number(quote?.payout), price = Number(quote?.ask_price);
      if (!quote?.id || !(price > 0) || price > stake || !(payout > price)) throw new Refused("Deriv returned an unusable quote.");
      if (input.action === "quote") return reply({ payout, price, currency: account.currency });
      if (account.mode === "real" && input.confirm !== "LIVE") return reply({ error: "Type LIVE to confirm a real-money trade." }, 400);
      if (input.automated !== true && (typeof input.minPayout !== "number" || payout < input.minPayout)) return reply({ error: "The price changed. Get a new quote." }, 409);
      if (typeof input.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId)) {
        return reply({ error: "A valid one-time trade request ID is required." }, 400);
      }

      // Automated bots get server-enforced daily limits; browser values can only tighten
      // the platform caps and cannot raise them.
      const requestedTrades = Number(input.maxTrades);
      const effectiveMaxTrades = Number.isInteger(requestedTrades) && requestedTrades >= 1
        ? Math.min(maxDailyTrades, requestedTrades) : maxDailyTrades;
      const requestedLoss = Number(input.dailyLoss);
      const effectiveDailyLoss = Number.isFinite(requestedLoss) && requestedLoss > 0
        ? Math.min(maxDailyLoss, requestedLoss) : maxDailyLoss;
      const requestedLossStreak = Number(input.maxLossStreak);
      const lossStreakLimit = input.automated === true && Number.isInteger(requestedLossStreak) && requestedLossStreak >= 1 && requestedLossStreak <= 10
        ? requestedLossStreak : 0;
      if (input.automated === true) {
        const dayStart = new Date();
        dayStart.setUTCHours(0, 0, 0, 0);
        const { count: dailyCount, error: countError } = await db.from("deriv_trades")
          .select("id", { count: "exact", head: true }).eq("user_id", user.id)
          .eq("account_id", account.id).gte("created_at", dayStart.toISOString());
        if (countError) return reply({ error: "Could not verify the bot's daily trade limit. No order was sent." }, 503);
        if ((dailyCount ?? 0) >= effectiveMaxTrades) return reply({ error: "The bot's daily contract limit has been reached." }, 429);
        const { count: openCount, error: openCountError } = await db.from("deriv_trades")
          .select("id", { count: "exact", head: true }).eq("user_id", user.id)
          .eq("account_id", account.id).in("status", ["open", "pending", "unknown"]);
        if (openCountError) return reply({ error: "Could not verify open bot contracts. No order was sent." }, 503);
        if ((openCount ?? 0) > 0) return reply({ error: "The bot is waiting for its previous contract to settle." }, 409);
        if (lossStreakLimit > 0) {
          const { data: recentLosses, error: lossError } = await db.from("deriv_trades")
            .select("profit").eq("user_id", user.id).eq("account_id", account.id)
            .eq("status", "settled").order("created_at", { ascending: false }).limit(lossStreakLimit);
          if (lossError) return reply({ error: "Could not verify the bot's loss-streak guard. No order was sent." }, 503);
          if ((recentLosses ?? []).length >= lossStreakLimit && (recentLosses ?? []).every((trade: Json) => Number(trade.profit ?? 0) <= 0)) {
            return reply({ error: "The bot stopped after reaching its consecutive-loss limit." }, 429);
          }
        }
      }

      // A timed-out or incompletely persisted order is ambiguous. Never place another
      // order on this account until the customer has reconciled it in Deriv.
      const { data: unresolved, error: unresolvedError } = await db.from("deriv_trades")
        .select("id,status").eq("user_id", user.id).eq("account_id", account.id)
        .in("status", ["pending", "unknown"]).limit(1);
      if (unresolvedError) return reply({ error: "Could not verify previous order state. No new order was sent." }, 503);
      if (unresolved?.length) return reply({
        error: "A previous order is still awaiting confirmation. Check your Deriv account and contact Ricom support before placing another order.",
        unresolvedTrade: unresolved[0].id,
      }, 409);

      const { data: tradeId, error } = await db.rpc("reserve_deriv_trade", {
        p_user: user.id, p_request: input.requestId, p_mode: account.mode, p_account: account.id,
        p_symbol: symbol, p_type: contractType, p_stake: stake, p_max_daily_loss: effectiveDailyLoss,
      });
      if (error) return reply({ error: error.message.includes("daily_loss_limit")
        ? "Daily loss limit reached."
        : error.message.includes("unresolved_trade") ? "Another order is still awaiting confirmation. Check your Deriv account before retrying."
        : error.code === "23505" ? "This trade request was already submitted. Check your Deriv account; it was not retried."
        : "This trade could not be recorded, so it was not sent." }, 409);
      try {
        const bought = (await socket.call({ buy: quote.id, price })).buy;
        if (!bought?.contract_id) throw new Error("no contract id");
        const saved = await db.from("deriv_trades").update({ status: "open", contract_id: bought.contract_id })
          .eq("id", tradeId).eq("user_id", user.id);
        if (saved.error) console.error("trade bought but not saved", bought.contract_id);
        return reply({ ok: true, contractId: bought.contract_id, payout, price, currency: account.currency });
      } catch (cause) {
        const rejected = cause instanceof Refused;
        await db.from("deriv_trades").update({
          status: rejected ? "rejected" : "unknown",
          note: rejected ? "Deriv rejected the order. Review your account before retrying." : "Check this trade in Deriv",
        }).eq("id", tradeId).eq("user_id", user.id);
        return reply({ error: rejected ? "Deriv did not accept this order. Review your account and quote before retrying." : "No confirmation was received from Deriv. Check your Deriv account before trading again." }, 502);
      }
    } finally { socket.close(); }
  } catch (error) {
    if (error instanceof Refused) {
      console.warn("deriv-trade refused:", error.message);
      return reply({ error: "Deriv did not accept the request. Review your account and try again." }, 502);
    }
    console.error("deriv-trade failed", error instanceof Error ? error.name : "unknown");
    return reply({ error: "Deriv trading request failed." }, 500);
  }
});
