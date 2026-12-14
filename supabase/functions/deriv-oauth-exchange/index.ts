import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const TOKEN_ENDPOINT = "https://auth.deriv.com/oauth2/token";
const ACCOUNTS_ENDPOINT = "https://api.derivws.com/trading/v1/options/accounts";

const extraOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",").map((value) => value.trim()).filter((value) => value.startsWith("https://"));
const allowedOrigin = (origin: string) =>
  origin === "https://ricom.mrcarguy254.workers.dev" ||
  origin === "http://localhost:5173" ||
  origin === "http://localhost:3000" ||
  extraOrigins.includes(origin);

const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, headers: HeadersInit, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decodeBase64 = (value: string) => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

async function encryptToken(token: string, userId: string, rawKey: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode("ricom:deriv-token:v1:" + userId);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData, tagLength: 128 },
    key,
    new TextEncoder().encode(token),
  );
  return { ciphertext: base64(new Uint8Array(encrypted)), iv: base64(iv) };
}

function safeAccounts(payload: unknown): Record<string, unknown>[] {
  if (!isRecord(payload)) return [];
  const root = isRecord(payload.data) ? payload.data : payload;
  const rows = Array.isArray(root.accounts) ? root.accounts : Array.isArray(payload.data) ? payload.data : [];
  return rows.slice(0, 30).flatMap((row) => {
    if (!isRecord(row)) return [];
    const id = typeof row.account_id === "string" ? row.account_id
      : typeof row.id === "string" ? row.id : null;
    if (!id || id.length > 128) return [];
    const loginid = typeof row.loginid === "string" ? row.loginid.slice(0, 64) : null;
    const currency = typeof row.currency === "string" ? row.currency.slice(0, 12) : null;
    const accountType = typeof row.account_type === "string" ? row.account_type.slice(0, 32) : null;
    const balance = typeof row.balance === "number" && Number.isFinite(row.balance) ? row.balance : null;
    return [{ account_id: id, loginid, currency, account_type: accountType, balance }];
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!allowedOrigin(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, headers, 405);

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) {
      return json({ error: "Sign in before connecting Deriv." }, headers, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const clientId = Deno.env.get("DERIV_OAUTH_CLIENT_ID");
    const redirectUri = Deno.env.get("DERIV_OAUTH_REDIRECT_URI");
    const encryptionKey = Deno.env.get("RICOM_DERIV_TOKEN_ENCRYPTION_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !clientId || !redirectUri || !encryptionKey) {
      return json({ error: "Deriv connection is not configured by the administrator yet." }, headers, 503);
    }

    let encryptionKeyBytes: Uint8Array;
    try {
      encryptionKeyBytes = decodeBase64(encryptionKey);
    } catch {
      return json({ error: "Deriv connection is not configured correctly. Contact an administrator." }, headers, 503);
    }
    if (encryptionKeyBytes.length !== 32) {
      return json({ error: "Deriv connection is not configured correctly. Contact an administrator." }, headers, 503);
    }

    const userToken = authorization.slice(7);
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(userToken);
    if (authError || !user) return json({ error: "Your Ricom session is invalid or expired." }, headers, 401);

    const rawBody = await req.text();
    if (rawBody.length > 12000) return json({ error: "Request is too large." }, headers, 413);
    let body: unknown;
    try { body = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON body." }, headers, 400); }
    if (!isRecord(body)) return json({ error: "A JSON object is required." }, headers, 400);
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const verifier = typeof body.codeVerifier === "string" ? body.codeVerifier : "";
    if (!/^[A-Za-z0-9._~-]{8,2048}$/.test(code) ||
        !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
      return json({ error: "The Deriv authorization response is invalid. Restart the connection." }, headers, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: permitted, error: limitError } = await admin.rpc("consume_deriv_oauth_exchange_limit", {
      p_user_id: user.id,
    });
    if (limitError || typeof permitted !== "boolean") {
      console.error("Deriv OAuth rate limiter unavailable");
      return json({ error: "Deriv connection is temporarily unavailable. Try again shortly." }, headers, 503);
    }
    if (!permitted) return json({ error: "Too many Deriv connection attempts. Wait one minute and retry." }, headers, 429);

    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });
    const tokenResponse = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
      body: form,
      signal: AbortSignal.timeout(12000),
    });
    if (!tokenResponse.ok) {
      // Never log the authorization code, verifier, token response body or provider credentials.
      console.warn("Deriv OAuth token exchange rejected with status", tokenResponse.status);
      return json({ error: "Deriv could not complete the account connection. Restart the connection and try again." }, headers, 401);
    }
    const tokenPayload: unknown = await tokenResponse.json();
    if (!isRecord(tokenPayload) || typeof tokenPayload.access_token !== "string" ||
        !tokenPayload.access_token || typeof tokenPayload.expires_in !== "number" ||
        !Number.isFinite(tokenPayload.expires_in) || tokenPayload.expires_in <= 0 ||
        tokenPayload.expires_in > 31536000) {
      return json({ error: "Deriv returned an invalid authorization response." }, headers, 502);
    }

    const encrypted = await encryptToken(tokenPayload.access_token, user.id, encryptionKeyBytes);
    const expiresAt = new Date(Date.now() + tokenPayload.expires_in * 1000).toISOString();

    // Account discovery is best-effort: a transient account API failure must not burn the
    // single-use authorization code without securely saving the successfully exchanged token.
    let accounts: Record<string, unknown>[] = [];
    let accountsCheckedAt: string | null = null;
    let accountsAvailable = false;
    try {
      const accountResponse = await fetch(ACCOUNTS_ENDPOINT, {
        headers: { Authorization: "Bearer " + tokenPayload.access_token, Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      if (accountResponse.ok) {
        accounts = safeAccounts(await accountResponse.json());
        accountsCheckedAt = new Date().toISOString();
        accountsAvailable = true;
      } else {
        console.warn("Deriv account discovery returned status", accountResponse.status);
      }
    } catch {
      console.warn("Deriv account discovery did not complete");
    }

    const { error: saveError } = await admin.from("deriv_oauth_vault").upsert({
      user_id: user.id,
      encrypted_access_token: encrypted.ciphertext,
      encryption_iv: encrypted.iv,
      token_expires_at: expiresAt,
      token_type: "Bearer",
      accounts,
      accounts_last_checked_at: accountsCheckedAt,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (saveError) {
      console.error("Could not persist encrypted Deriv credential", saveError.code ?? "unknown");
      return json({ error: "Deriv authorization succeeded, but Ricom could not securely save the connection. Contact support before retrying." }, headers, 503);
    }

    return json({
      connected: true,
      tokenExpiresAt: expiresAt,
      accounts,
      accountsAvailable,
      message: accountsAvailable
        ? "Deriv account connected securely. Trading remains disabled until demo execution and risk controls are verified."
        : "Deriv authorization is stored securely. Account details could not be loaded yet; retry account sync.",
      tradingEnabled: false,
    }, headers);
  } catch (error) {
    console.error("deriv-oauth-exchange failed", error instanceof Error ? error.name : "unknown error");
    return json({ error: "Ricom could not complete the Deriv connection. Please try again." }, headers, 500);
  }
});
