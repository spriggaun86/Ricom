import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { safeDerivAccounts } from "../_shared/derivVault.ts";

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

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!allowedOrigin(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, headers, 405);

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) {
      return json({ error: "Sign in to view your Deriv connection." }, headers, 401);
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json({ error: "Deriv connection is not configured." }, headers, 503);
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !user) return json({ error: "Your Ricom session is invalid or expired." }, headers, 401);

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await admin.from("deriv_oauth_vault")
      .select("token_expires_at,accounts,accounts_last_checked_at")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      console.error("Could not read Deriv connection status", error.code ?? "unknown");
      return json({ error: "Could not load Deriv connection status." }, headers, 503);
    }
    if (!data) return json({ connected: false, expired: false, accounts: [], tokenExpiresAt: null }, headers);

    const expiresAt = typeof data.token_expires_at === "string" ? data.token_expires_at : null;
    const expiryTime = expiresAt ? Date.parse(expiresAt) : 0;
    const connected = Number.isFinite(expiryTime) && expiryTime > Date.now() + 60000;
    const accounts = safeDerivAccounts({ data: { accounts: data.accounts } });
    return json({
      connected,
      expired: !connected,
      accounts,
      tokenExpiresAt: expiresAt,
      accountsLastCheckedAt: data.accounts_last_checked_at,
      accountListingEnabled: false,
      tradeScopeRequested: false,
      tradingEnabled: false,
    }, headers);
  } catch (error) {
    console.error("deriv-oauth-status failed", error instanceof Error ? error.name : "unknown error");
    return json({ error: "Could not load Deriv connection status." }, headers, 500);
  }
});
