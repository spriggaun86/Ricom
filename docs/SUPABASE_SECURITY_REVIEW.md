# Ricom Supabase and Edge Function security review

**Reviewed:** 14 December 2026  
**Project:** ricom (EU West)  
**Scope:** live migration ledger, current RLS/grants, privileged SQL functions and deployed spriggo-chat.

## Summary

The deployed spriggo-chat Edge Function is ACTIVE with JWT verification enabled. At review time its source matched main; this PR adds optional exact-origin ALLOWED_ORIGINS support, which must be deployed after merge with JWT verification still enabled. Live catalog inspection confirms RLS is enabled on the application tables. User-facing policies scope profile, strategy, simulation, test-history, subscription, payment and protection-session data to the authenticated owner, with admin access only where explicitly intended.

This does not certify Ricom for live trading. There is no authenticated Deriv order gateway, broker-side risk engine or real-deal reconciliation in this release.

## Migration ledger reconciliation

The current Supabase migration ledger contains:

- 20261207150557 ricom_initial_foundation
- 20261207150610 ricom_foreign_key_indexes
- 20261207154046 add_persistent_strategy_rule_tests
- 20261208183609 add_backtest_context_columns
- 20261210121719 global_chat_rate_limit
- 20261211123128 add_admin_presence_and_overview
- 20261211123206 add_admin_presence_and_overview
- 20261211125107 safe_disconnect_protection
- 20261211125122 grant_protection_session_read
- 20261211125515 protection_rpcs_private_impl
- 20261211125736 enforce_safe_disconnect_demo_caps

The repository now uses the exact 20261207154046 version for the persistent rule-test migration. The 20261211123128 ledger entry has no matching repository file; a later 20261211123206 migration with the same name is present and creates the final admin-presence schema. Recover the earlier SQL if exact historical replay is required.

The repository also contains 20261207214500_harden_public_table_grants, 20261207220000_add_private_admin_roles and 20261207230000_subscription_billing_foundation, which are not recorded in the current production migration ledger. The live catalog shows the intended restrictive grants, private role table and billing tables exist, but the ledger alone cannot prove whether these exact files were applied or equivalent SQL was run manually. Do not blindly run db push against production. Compare the linked schema with these migrations and test the full migration set against a clean staging project first.

The three baseline migrations were reconstructed from the live schema because the original files were not under version control. They have not been replay-tested against an empty database. Treat clean-project replay as a release gate.

## RLS and grants

Live catalog inspection confirmed RLS on profiles, strategies, simulation_runs, simulated_trades, strategy_rule_tests, subscriptions, payment_transactions, ricom_protection_sessions, user_presence, private.user_roles and private.chat_rate_limits.

The reviewed policies scope user records with auth.uid(). The private role table permits a user to read only their own role. chat_rate_limits and user_presence have RLS enabled but no policies; the current grants keep direct client access closed. chat_rate_limits is service-role-only. Presence is managed through narrow RPCs. Do not add broad SELECT or write grants to either table.

The browser must never authorize from user-editable user_metadata or a browser-supplied admin flag. Keep admin roles in private.user_roles and verify the role inside privileged functions.

## Security Advisor findings

Current Supabase Security Advisor findings:

- **Warning — leaked-password protection disabled.** Enable it in the Supabase Dashboard under Authentication password security before public onboarding.
- **Warning — three SECURITY DEFINER RPCs are executable by authenticated users:** ricom_admin_overview(), ricom_presence_heartbeat() and ricom_presence_offline().
  - ricom_admin_overview() checks auth.uid() against private.user_roles before returning platform metrics.
  - ricom_presence_heartbeat() derives the user from auth.uid() and updates only that user's presence.
  - ricom_presence_offline() deletes only the row belonging to auth.uid().
- **Informational — RLS without policies** on private.chat_rate_limits and public.user_presence. These tables are intentionally closed to direct client access by grants; access goes through service-role processing or the scoped presence RPCs.

These privileged RPCs are intentional in the current design, but their actor checks, empty search_path, ownership restrictions and grants must be preserved and re-reviewed whenever the functions change. Do not suppress the warnings without a documented reason.

The five private protection implementation functions are also SECURITY DEFINER with an empty search_path and are executable by authenticated at the PostgreSQL grant level. Each function derives the actor from auth.uid(), restricts updates to that user's session, and the start function rejects live mode and enforces the $10/$25/one-position demo profile. The database catalog query cannot establish which schemas are exposed by the hosted PostgREST API; verify in Supabase API Settings that private is not in the exposed schemas list. Keep private excluded.

## spriggo-chat Edge Function

The deployed function is ACTIVE with verify_jwt enabled. Its existing source matches the main-branch implementation; the PR adds optional ALLOWED_ORIGINS support. Redeploy the merged source after merge and keep verify_jwt enabled. Code review confirms it:
- validates the bearer token with Supabase Auth getUser;
- allows only explicitly configured origins and supports additional exact HTTPS origins via ALLOWED_ORIGINS;
- accepts POST and OPTIONS only;
- limits request size and message length;
- validates numeric market and candle fields;
- resolves admin status from the private database role table, not request JSON;
- applies a shared database-backed per-user rate limit;
- keeps Groq and service-role secrets server-side;
- tells the model it cannot place trades or guarantee returns.

Keep JWT verification enabled and do not use wildcard CORS origins. When adding a custom production domain, add its exact origin to ALLOWED_ORIGINS and test authenticated preflight and POST requests.

## External configuration gates

The connected database tools cannot change the hosted Auth password-security setting. Enable leaked-password protection in the Supabase Dashboard. Also verify production SMTP, the signup OTP template, recovery email template, Site URL and redirect allowlist.

## Remaining release checks

- Run all migrations against a clean staging project and compare the result to the expected live schema.
- Reconcile the extra migration-ledger entry and the repository-only migration files before running production db push.
- Enable leaked-password protection and rerun Supabase security checks.
- Verify a non-admin cannot call the admin overview RPC; verify each owner account can.
- Exercise signup OTP, resend OTP, password recovery and password update using production SMTP.
- Keep real Deriv execution and paid checkout disabled until separate end-to-end security reviews pass.
