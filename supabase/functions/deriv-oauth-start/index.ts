import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { hashDerivOAuthState } from "../_shared/derivVault.ts";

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
      return json({ error: "Sign in before connecting Deriv." }, headers, 401);
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error("Deriv OAuth server configuration is incomplete");
      return json({ error: "Deriv connection is temporarily unavailable. Please try again later." }, headers, 503);
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const userToken = authorization.slice(7);
    const { data: { user }, error: authError } = await authClient.auth.getUser(userToken);
    if (authError || !user) {
      return json({ error: "Your Ricom session is invalid or expired." }, headers, 401);
    }

    const rawBody = await req.text();
    if (rawBody.length > 2000) return json({ error: "Request is too large." }, headers, 413);
    let body: unknown;
    try { body = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON body." }, headers, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "A JSON object is required." }, headers, 400);
    }
    const state = (body as Record<string, unknown>).state;
    if (typeof state !== "string" || !/^[a-f0-9]{64}$/.test(state)) {
      return json({ error: "Invalid OAuth state. Restart the connection." }, headers, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: permitted, error: limitError } = await admin.rpc("consume_deriv_oauth_exchange_limit", {
      p_user_id: user.id,
    });
    if (limitError || typeof permitted !== "boolean") {
      console.error("Deriv OAuth state rate limiter unavailable");
      return json({ error: "Deriv connection is temporarily unavailable. Try again shortly." }, headers, 503);
    }
    if (!permitted) {
      return json({ error: "Too many Deriv connection attempts. Wait one minute and retry." }, headers, 429);
    }

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { error: saveError } = await admin.from("deriv_oauth_pending").upsert({
      user_id: user.id,
      state_hash: await hashDerivOAuthState(state),
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (saveError) {
      console.error("Could not register Deriv OAuth state", saveError.code ?? "unknown");
      return json({ error: "Ricom could not start the Deriv connection. Please try again." }, headers, 503);
    }
    return json({ registered: true, expiresAt }, headers, 201);
  } catch (error) {
    console.error("deriv-oauth-start failed", error instanceof Error ? error.name : "unknown error");
    return json({ error: "Ricom could not start the Deriv connection. Please try again." }, headers, 500);
  }
});
