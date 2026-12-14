# Ricom Supabase and Edge Function security review

**Reviewed:** 14 December 2026  
**Project:** ricom (EU West)  
**Scope:** Supabase migration history, live RLS/grants/policies, privileged SQL functions, and deployed spriggo-chat function.

## Summary

The live database is healthy. The reviewed user-owned public tables have RLS enabled and ownership policies scoped with auth.uid(). Billing tables are read-only to authenticated clients. The private role table only permits a signed-in user to read their own role. The deployed spriggo-chat Edge Function exactly matches the repository source and has JWT verification enabled.

This review is not a certification for live trading. Ricom still has no authenticated Deriv order gateway, broker-side risk engine, or real-deal reconciliation.

## Findings

### 1. Migration history is not fully reproducible from this repository

Supabase reports applied migrations that are not present in the repository's supabase/migrations directory:

- 20261207150557 ricom_initial_foundation
- 20261207150610 ricom_foreign_key_indexes
- 20261208183609 add_backtest_context_columns
- 20261211123128 add_admin_presence_and_overview

The database also reports two admin-presence migration entries with different versions, while the repository contains only the 20261211123206 file. Do not reset a database or replay the repository migrations on a fresh project until the missing original SQL is recovered and migration order is reconciled. Reconstructing old migrations from memory would risk schema drift and data loss.

### 2. Security Advisor findings

The live Supabase Security Advisor currently reports:

- Leaked-password protection disabled (warning).
- Three authenticated-callable SECURITY DEFINER functions: ricom_admin_overview(), ricom_presence_heartbeat(), and ricom_presence_offline().
- RLS enabled without policies on private.chat_rate_limits and public.user_presence.

The two tables are currently closed to anon/authenticated direct table access by grants. chat_rate_limits is service-role-only. user_presence is written through narrow RPCs. The no-policy notices therefore describe intentionally closed direct table access, not a public read path.

The three privileged functions were inspected:
- ricom_admin_overview() checks auth.uid() against private.user_roles before returning aggregate platform metrics. Keep this check server-side and do not accept a browser-supplied admin flag.
- ricom_presence_heartbeat() derives the row owner from auth.uid() and upserts only that user's presence.
- ricom_presence_offline() deletes only the row belonging to auth.uid().

These are intentional privileged operations, but they remain visible in the Security Advisor because authenticated clients can execute them. Keep their search_path empty, retain explicit actor checks, and review their definitions and grants whenever they change. Do not suppress the warnings without a documented reason.

### 3. RLS and grants

Live catalog inspection confirmed RLS is enabled on profiles, strategies, simulation_runs, simulated_trades, strategy_rule_tests, subscriptions, payment_transactions, ricom_protection_sessions, user_presence, private.user_roles and private.chat_rate_limits.

Reviewed policies scope profiles, strategies, simulations, trades, rule-test history, subscriptions, payment transactions and protection sessions to the owning user, with admin visibility only where explicitly intended. The private role table permits a user to read only their own role. Browser roles do not have direct access to the chat rate-limit table or the presence table.

Continue to use app_metadata/private role records for authorization. Never authorize from user-editable user_metadata. Never place the Supabase service-role key in a Vite environment variable or browser bundle.

### 4. Safe-disconnect protection

The database rejects live-mode protection because authenticated Deriv execution is not implemented. Demo protection is constrained to the approved profile: $10 maximum stake, $25 session loss cap and one open position. A database watchdog pauses sessions after missed heartbeats. Keep this demo-only gate in place until the broker-side order lifecycle can enforce equivalent controls independently of the browser.

### 5. spriggo-chat Edge Function

The deployed function source matches the repository file. Supabase reports the function ACTIVE with verify_jwt enabled. The function:
- verifies the bearer token with Supabase Auth getUser;
- checks the request origin against an explicit allowlist;
- accepts POST only and handles OPTIONS;
- caps request body size and message length;
- validates numeric market and candle fields;
- resolves admin status from the private database role check, not request JSON;
- applies a shared database-backed per-user rate limit;
- keeps Groq and service-role secrets server-side;
- explicitly tells the model it cannot place trades or guarantee returns.

Keep the Edge Function's JWT verification enabled. When adding a production custom domain, add that exact origin to the CORS allowlist and test preflight plus authenticated requests. Do not use wildcard origins.

## Required external action

Leaked-password protection cannot be changed by this repository patch or the connected database tools. Enable it in the Supabase Dashboard under Authentication security/password settings before public onboarding. Also verify production SMTP, the signup OTP template, recovery email template, Site URL and redirect allowlist.

## Follow-up gates

- Recover the missing historical migration SQL from the original development environment or a trusted backup, then reconcile migration history.
- Add a clean-project migration replay test once the full migration set is recovered.
- Enable leaked-password protection and rerun Supabase security checks.
- Verify admin overview rejection for a non-admin and successful access for both owner accounts.
- Verify signup OTP, resend OTP, password recovery and password update using production SMTP.
- Keep live Deriv execution and paid checkout disabled until their own end-to-end security reviews pass.
