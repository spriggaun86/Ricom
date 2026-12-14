# Ricom production operations runbook

## Release posture

Ricom is a strategy-research and demo/paper-trading beta until authenticated Deriv demo execution, broker reconciliation, server-side risk enforcement and the associated release gates are complete. Do not enable real-money orders, unattended execution, deposits, withdrawals or paid checkout based on a successful frontend build.

## Before each release

1. Confirm the PR checks are green: dependency audit, Vitest suite and production TypeScript/Vite build.
2. Confirm the Supabase project is healthy and the migration history matches the repository.
3. Review Supabase security and performance issues. Treat SECURITY DEFINER functions as privileged APIs: require an explicit auth.uid() check, use an empty search_path, grant execute only to the intended role, and verify row ownership inside the function.
4. Confirm the spriggo-chat function is ACTIVE with JWT verification enabled. Verify SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY and GROQ_API_KEY exist as server-side secrets. Never expose service-role or Groq keys in Vite variables.
5. Verify the production Site URL and redirect allowlist in Supabase Auth. Confirm the email OTP template includes the token placeholder and that production SMTP delivers signup and recovery emails.
6. Confirm leaked-password protection is enabled in Supabase Auth before public onboarding.
7. Confirm the Cloudflare deployment uses the intended branch, npm run build, and dist output. The public/_headers file must be copied into the deployed static assets. Cloudflare Workers Static Assets applies these rules to static-file responses; any future Worker-generated responses must set the same headers in the Worker response.

## Smoke test

- Open the production URL in a private browser window and confirm no console errors.
- Create an account, receive and verify the six-digit signup code, then sign out and sign in.
- Request a password reset, open the email link on the production domain, set a new password and sign in with it.
- Request a new signup code and verify the resend flow is rate-limited by Supabase Auth.
- Verify the auth dialog can be operated by keyboard: focus enters the dialog, Tab stays inside, Escape closes it, labels are announced and status messages are read.
- Confirm a normal user cannot see or call admin-only operations; confirm each owner account can access the Admin Console only if its role exists in the private role table.
- Confirm Spriggo AI rejects missing/invalid JWTs, rejects unapproved origins, enforces request-size limits and returns 429 when the persistent per-user limit is reached.
- Confirm public Deriv market data reconnects and marks old quotes stale. Do not interpret public market data as an authenticated trading account.
- Run all strategy tests and paper-wallet restore/validation tests. Confirm all paper activity is clearly labelled simulation.
- Verify the latest deployment commit matches the PR merge commit and repeat the core smoke tests after deployment.

## Incident and rollback

1. Stop new simulation/rule-test activity if the market feed, auth service or Supabase database is unhealthy.
2. Keep live execution disabled; the current release has no authenticated Deriv order gateway.
3. Record the affected release commit, UTC time window, affected service and non-sensitive error identifiers.
4. Revert the Cloudflare deployment to the last known-good build and, if a database change caused the incident, apply a reviewed forward-fix. Do not blindly drop tables or reset production migrations.
5. Re-run the smoke test and confirm Supabase security advisors are clear or have documented, accepted exceptions.

## Known external configuration gates

- Supabase Auth leaked-password protection is currently reported disabled. Enable it in the Supabase Dashboard under Authentication security/password settings; this repository cannot toggle that hosted Auth setting.
- Production email OTP and password-recovery templates, SMTP delivery, Site URL and redirect allowlist must be verified in the dashboard.
- Cloudflare deployment and the live production smoke test must be verified after merge; GitHub CI alone does not prove deployment.
- The repository currently has no committed package-lock.json. Generate and commit one from a clean install before treating CI dependency resolution as reproducible.
- Billing and real Deriv execution remain disabled until their separate security, compliance and end-to-end release gates pass.
