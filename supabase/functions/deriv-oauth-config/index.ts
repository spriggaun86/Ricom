import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const extras = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((v) => v.trim()).filter((v) => v.startsWith("https://"));
const allowed = (origin: string) => origin === "https://ricom.mrcarguy254.workers.dev" || origin === "http://localhost:5173" || origin === "http://localhost:3000" || extras.includes(origin);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!allowed(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) return new Response(JSON.stringify({ error: "Sign in to connect Deriv." }), { status: 401, headers });
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const clientId = Deno.env.get("DERIV_OAUTH_CLIENT_ID");
    const redirectUri = Deno.env.get("DERIV_OAUTH_REDIRECT_URI");
    const missing = [
      !url && "SUPABASE_URL",
      !anon && "SUPABASE_ANON_KEY",
      !clientId && "DERIV_OAUTH_CLIENT_ID",
      !redirectUri && "DERIV_OAUTH_REDIRECT_URI",
    ].filter(Boolean);
    if (missing.length) {
      console.error("Deriv OAuth configuration missing environment variables", missing);
      return new Response(JSON.stringify({ error: "Deriv connection settings are temporarily unavailable. Please try again later." }), { status: 503, headers });
    }
    const auth = createClient(url!, anon!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } } });
    const { data: { user }, error } = await auth.auth.getUser(authorization.slice(7));
    if (error || !user) return new Response(JSON.stringify({ error: "Your Ricom session is invalid or expired." }), { status: 401, headers });
    let callback: URL;
    try { callback = new URL(redirectUri!); } catch { return new Response(JSON.stringify({ error: "Deriv authorization is temporarily unavailable. Please contact support." }), { status: 503, headers }); }
    if (callback.protocol !== "https:" || !clientId!.trim()) return new Response(JSON.stringify({ error: "Deriv authorization is temporarily unavailable. Please contact support." }), { status: 503, headers });
    return new Response(JSON.stringify({ clientId: clientId!.trim(), redirectUri: callback.toString() }), { status: 200, headers });
  } catch (error) {
    console.error("deriv-oauth-config failed", error instanceof Error ? error.name : "unknown");
    return new Response(JSON.stringify({ error: "Could not load Deriv authorization settings." }), { status: 500, headers });
  }
});
