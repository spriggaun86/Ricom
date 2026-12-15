# Ricom operations runbook

Scope: the research / demo / paper-trading beta. Real-money execution and payments stay disabled (see the
[production-readiness audit](PRODUCTION_READINESS_AUDIT.md)).

## Environments and configuration

| Where | Setting | Purpose |
|---|---|---|
| Cloudflare build env | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser Supabase client. Publishable key only. |
| Supabase function secrets | `GROQ_API_KEY` | Spriggo AI provider. |
| Supabase function secrets | `ALLOWED_ORIGINS` | Comma-separated extra **https** origins allowed to call `spriggo-chat` (for example a custom domain). The `workers.dev` origin and localhost are built in. |
| Supabase function secrets (future billing) | `FLW_SECRET_KEY`, `FLW_WEBHOOK_HASH` | Flutterwave checkout creation and webhook verification. Do not set until the merchant account is approved and the billing functions are reviewed. |
| GitHub repository variable | `SITE_URL` | Enables the hourly smoke/uptime check. |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected into Edge Functions by Supabase.
Never put the service-role key or any provider secret in browser code.

## Deploying

1. Merge to `main` only when the **Ricom build** workflow is green (dependency install, audit, Vitest and production TypeScript/Vite build). The lockfile is committed. CI uses strict `npm ci`.
2. Cloudflare builds `npm run build` and serves `dist`. `public/_headers` ships the security headers.
3. Apply any new database migrations (below) **before** the frontend that depends on them.
4. Run the smoke test: `node scripts/smoke.mjs https://<production-url>` or run the **Ricom smoke test** workflow.
5. Sign in with a real account once and check: Overview loads, a rule test runs and saves, Paper trading shows a live price.

## Rolling back

- **Frontend:** in the Cloudflare dashboard open the project's Deployments and roll back to the previous successful
  deployment (or `git revert <commit>` on `main` and let CI redeploy). No data migration is needed for frontend-only changes.
- **Database:** migrations are forward-only. Roll back by writing a new migration that reverses the change; never edit an applied one.
  Take a Supabase backup (Dashboard → Database → Backups) before any destructive migration.
- **Edge function:** redeploy the previous revision of `supabase/functions/spriggo-chat` (`supabase functions deploy spriggo-chat`
  from the previous commit).

## Database migrations

The migration ledger and repository file list are not yet identical. The rule-test migration filename is aligned to the production ledger version 20261207154046. The ledger also has an extra 20261211123128 admin-presence entry, while three repository migrations (20261207214500, 20261207220000, 20261207230000) are not recorded in the production ledger. Review docs/SUPABASE_SECURITY_REVIEW.md before using db push. The baseline migrations are reconstructed and have not been replay-tested on an empty project.



- Migrations live in `supabase/migrations`. The three baseline files (`20261207150557`, `20261207150610`, `20261208183609`) were
  **reconstructed from the live production schema** in December 2026 because the originals were applied outside version control.
  They share the production version numbers, so `supabase db push` skips them there, while a fresh database (staging/local)
  can now be built from the repository. They have not been executed against an empty database yet; do that in staging before relying on them.
- All migrations are written to be re-runnable (`if not exists`, `drop policy if exists`).
- Check for drift any time with the Supabase CLI: `supabase db diff --linked` should report no changes.
- Verified against production on 14 Dec 2026 (read-only): RLS enabled on every application table; `anon` has no table privileges and
  cannot execute any application function; admin and protection RPCs are scoped to `auth.uid()` / the admin role;
  the `ricom-safe-disconnect-watchdog` cron job is active.
- The Supabase advisor reports `SECURITY DEFINER` functions executable by signed-in users
  (`ricom_admin_overview`, `ricom_presence_heartbeat`, `ricom_presence_offline`). This is intentional: each checks `auth.uid()`
  (and the admin role for the overview) inside the function, and `anon` cannot execute them.

## Manual steps that cannot be done from code

These are dashboard settings; tick them off before public onboarding.

- [ ] **Enable leaked-password protection** — Supabase → Authentication → Providers/Policies → Password security.
- [ ] **Keep private schema unexposed** — Supabase → Project Settings → API → Exposed schemas: confirm private is not listed.
- [ ] **Allow the password-reset redirect** — Supabase → Authentication → URL Configuration: set *Site URL* to the production URL and add it (and any preview URLs) to *Redirect URLs*. Without this, reset links fail or fall back to the wrong site.
- [ ] **Production email delivery** — configure a custom SMTP provider and the confirmation/OTP and recovery templates (steps and ready-made templates: `docs/AUTH_EMAIL_SETUP.md`, `supabase/templates/`); the default Supabase mailer is rate-limited and not for production.
- [ ] **Auth rate limits** — review sign-in, OTP and sign-up limits under Authentication → Rate Limits.
- [ ] Set `GROQ_API_KEY` (and `ALLOWED_ORIGINS` if using a custom domain) as function secrets; deploy `spriggo-chat`.
- [ ] Before enabling subscriptions: complete Flutterwave merchant onboarding, add and staging-test a currency-aware billing migration, implement hosted checkout + signed webhook verification, test duplicate/out-of-order webhooks and refunds, and only then add `FLW_SECRET_KEY` / `FLW_WEBHOOK_HASH` as Supabase function secrets.
- [ ] Set the `SITE_URL` GitHub repository variable to enable hourly uptime checks.
- [ ] Confirm both owner accounts can sign in and see the Admin Console, and a non-admin account cannot.
- [ ] Take a database backup and rehearse a restore into a scratch project.

## Incident quick reference

| Symptom | Likely cause | First action |
|---|---|---|
| "STALE QUOTE" badge / paper orders refuse | No live tick for 30 s: Deriv outage, market closed, or blocked WebSocket | Check Deriv status; check the CSP `connect-src` still lists `wss://api.derivws.com` |
| Sign-in or saving fails everywhere | Supabase outage, or CSP blocks the Supabase domain | Supabase status page; browser console for CSP violations |
| Spriggo says "not fully configured" (503) | Missing function secret | Set `GROQ_API_KEY`, redeploy function |
| Spriggo is blocked from the browser (403) | Origin not allowed | Add the origin to `ALLOWED_ORIGINS` |
| Paper entries blocked for a signed-in user | Safe-disconnect session not active / heartbeat missed | Expected: user resumes monitoring; check `ricom_protection_sessions` |
| White screen | Unhandled render error | The error boundary shows a reload card; check the browser console and the latest deploy |
