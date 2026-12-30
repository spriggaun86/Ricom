import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { decryptDerivToken, safeDerivAccounts } from "../_shared/derivVault.ts";

const allowedOrigins = new Set([
  "https://ricom.mrcarguy254.workers.dev",
  "http://localhost:5173",
  "http://localhost:3000",
  ...(Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((v) => v.trim()).filter((v) => v.startsWith("https://")),
]);
const decodeKey = (value: string) => {
  const compact = value.trim().replace(/\s+/g, "");
  const normalized = compact.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 === 1) {
    throw new Error("Invalid encryption key encoding");
  }
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
};
const json = (body: unknown, headers: HeadersInit, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, headers, 405);

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Sign in to view your Deriv connection." }, headers, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const keyText = Deno.env.get("RICOM_DERIV_TOKEN_ENCRYPTION_KEY");
    const appId = Deno.env.get("DERIV_OAUTH_CLIENT_ID")?.trim();
    const missing = [
      !url && "SUPABASE_URL",
      !anon && "SUPABASE_ANON_KEY",
      !service && "SUPABASE_SERVICE_ROLE_KEY",
      !keyText && "RICOM_DERIV_TOKEN_ENCRYPTION_KEY",
      !appId && "DERIV_OAUTH_CLIENT_ID",
    ].filter(Boolean);
    if (missing.length) {
      console.error("Deriv connection configuration missing environment variables", missing);
      return json({ error: "Deriv connection is temporarily unavailable. Please try again later." }, headers, 503);
    }
    let key: Uint8Array;
    try {
      key = decodeKey(keyText!);
    } catch {
      console.error("Deriv token encryption key is not valid Base64");
      return json({ error: "Deriv connection is temporarily unavailable. Please contact support." }, headers, 503);
    }
    if (key.length !== 32) {
      console.error("Deriv token encryption key has an invalid length");
      return json({ error: "Deriv connection is temporarily unavailable. Please contact support." }, headers, 503);
    }

    const auth = createClient(url!, anon!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await auth.auth.getUser(authorization.slice(7));
    if (authError || !user) return json({ error: "Your Ricom session is invalid or expired." }, headers, 401);

    const admin = createClient(url!, service!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: row, error } = await admin.from("deriv_oauth_vault")
      .select("encrypted_access_token,encryption_iv,token_expires_at,accounts,accounts_last_checked_at")
      .eq("user_id", user.id).maybeSingle();
    if (error) {
      console.error("Could not read Deriv vault", error.code ?? "unknown");
      return json({ error: "Could not load Deriv connection status." }, headers, 503);
    }
    if (!row) return json({ connected: false, expired: false, accounts: [], accountListingEnabled: false, tradeScopeRequested: true, tradingEnabled: false }, headers);

    const expiry = typeof row.token_expires_at === "string" ? Date.parse(row.token_expires_at) : 0;
    if (!Number.isFinite(expiry) || expiry <= Date.now() + 60000) {
      return json({ connected: false, expired: true, accounts: [], tokenExpiresAt: row.token_expires_at, accountListingEnabled: false, tradeScopeRequested: true, tradingEnabled: false }, headers);
    }

    let token: string;
    try {
      token = await decryptDerivToken(String(row.encrypted_access_token), String(row.encryption_iv), user.id, key);
    } catch {
      console.error("Deriv vault decryption failed for authenticated user");
      return json({ error: "Could not securely read your Deriv connection. Reconnect your account." }, headers, 503);
    }

    const response = await fetch("https://api.derivws.com/trading/v1/options/accounts", {
      headers: { Authorization: "Bearer " + token, "Deriv-App-ID": appId!, Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 403) {
      return json({
        connected: true, expired: false, accounts: [], tokenExpiresAt: row.token_expires_at,
        accountListingEnabled: false, tradeScopeRequested: true, scopeMissing: true, tradingEnabled: false,
        message: "Reconnect Deriv and approve the trade permission to enable your account list.",
      }, headers);
    }
    if (response.status === 401) {
      return json({ connected: false, expired: true, accounts: [], tokenExpiresAt: row.token_expires_at, accountListingEnabled: false, tradeScopeRequested: true, tradingEnabled: false, message: "Deriv authorization expired. Reconnect your account." }, headers);
    }
    if (!response.ok) {
      console.warn("Deriv account list request failed", response.status);
      return json({ error: "Deriv could not return your account list. Please try again shortly." }, headers, 502);
    }

    const accounts = safeDerivAccounts(await response.json());
    const checkedAt = new Date().toISOString();
    const { error: saveError } = await admin.from("deriv_oauth_vault")
      .update({ accounts, accounts_last_checked_at: checkedAt, updated_at: checkedAt })
      .eq("user_id", user.id);
    if (saveError) console.warn("Could not cache safe Deriv account summary", saveError.code ?? "unknown");
    return json({
      connected: true, expired: false, accounts, tokenExpiresAt: row.token_expires_at,
      accountsLastCheckedAt: checkedAt, accountListingEnabled: true, tradeScopeRequested: true,
      scopeMissing: false, tradingEnabled: false,
    }, headers);
  } catch (error) {
    console.error("deriv-oauth-status failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "Could not load Deriv connection status." }, headers, 500);
  }
});
