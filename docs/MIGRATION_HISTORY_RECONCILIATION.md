# Supabase migration-history reconciliation report

**Project:** `ffirxihotcxhiavxznwl`  
**Inspection date:** 2026-12-14  
**Scope:** Read-only inspection of the remote migration ledger, live tables, grants, RLS policies, indexes, and selected function definitions.

No SQL migrations, schema changes, or migration-history repairs were executed during this inspection.

## Findings

### 1. Remote ledger and repository do not match

The remote `supabase_migrations.schema_migrations` ledger contains these versions:

- `20261207150557` — `ricom_initial_foundation`
- `20261207150610` — `ricom_foreign_key_indexes`
- `20261207154046` — `add_persistent_strategy_rule_tests`
- `20261208183609` — `add_backtest_context_columns`
- `20261210121719` — `global_chat_rate_limit`
- `20261211123128` — `add_admin_presence_and_overview`
- `20261211123206` — `add_admin_presence_and_overview`
- `20261211125107` — `safe_disconnect_protection`
- `20261211125122` — `grant_protection_session_read`
- `20261211125515` — `protection_rpcs_private_impl`
- `20261211125736` — `enforce_safe_disconnect_demo_caps`

The repository has migration files for `20261207214500`, `20261207220000`, and `20261207230000`, but those versions are absent from the remote ledger.

The remote ledger also has an extra `20261211123128` record with the same migration name as the repository's `20261211123206` file. There is no matching `20261211123128_*.sql` file in the current repository.

### 2. The three missing-ledger migrations' schema effects are present

Read-only checks found the following live objects and settings:

| Migration file absent from ledger | Verified live effects |
|---|---|
| `20261207214500_harden_public_table_grants.sql` | Authenticated grants match the intended per-table grants for profiles, strategies, simulation runs, simulated trades and strategy rule tests. No `anon` or `PUBLIC` table grants were returned for those tables. RLS is enabled. |
| `20261207220000_add_private_admin_roles.sql` | `private.user_roles` exists with RLS enabled; the own-role SELECT policy exists; authenticated has private-schema usage and table SELECT; anon does not; `public.is_ricom_admin()` exists as SECURITY INVOKER and is executable by authenticated, not anon. |
| `20261207230000_subscription_billing_foundation.sql` | `public.subscriptions` and `public.payment_transactions` exist with the expected columns, constraints, indexes, RLS, owner-only SELECT policies and authenticated SELECT-only grants. Anon has no table privileges. |

The live `user_presence` table and the definitions of `ricom_presence_heartbeat()`, `ricom_presence_offline()`, and `ricom_admin_overview()` match the repository's `20261211123206_add_admin_presence_and_overview.sql` implementation. The admin overview and presence functions are SECURITY DEFINER but check `auth.uid()`; the admin overview also checks the private admin role before returning data.

### 3. The duplicate admin-presence ledger entry remains unresolved

The live schema is consistent with the current `20261211123206` migration file. However, the database ledger alone does not prove that `20261211123128` was an identical earlier copy. Its original SQL artifact is not present in the current repository.

Do **not** mark `20261211123128` as reverted until its original SQL or deployment/audit history has been checked. Removing a ledger record is a tracking change, not a schema rollback.

### 4. Deriv OAuth migration is pending as expected

The repository contains `20261214130000_deriv_oauth_token_vault.sql`; that version is not in the remote ledger. The corresponding vault, pending-state, and rate-limit tables are not yet deployed. The three Deriv Edge Functions are also not deployed. This is intentional: secrets are not configured and the migration-history drift has not been repaired.

## Safe reconciliation sequence

Use a trusted machine with the Supabase CLI authenticated and the project linked. First back up the database and run `supabase migration list` to confirm the exact local/remote diff.

The three missing-ledger versions may be recorded as already applied **only after reviewing this report against the live schema and confirming no later manual change invalidated those objects**. Supabase's migration-repair command changes the history table only; it does not run the SQL. Run one version at a time:

```sh
supabase migration repair --status applied 20261207214500
supabase migration repair --status applied 20261207220000
supabase migration repair --status applied 20261207230000
```

Then investigate the extra `20261211123128` entry. If its original SQL is proven to be the same migration already represented by `20261211123206`, record the decision and remove only the redundant history entry with the documented `--status reverted` repair. If it differs, restore the missing migration file or create an explicit forward-only reconciliation migration instead.

After the ledger is aligned, run `supabase migration list` again, test the pending migrations against a non-production database, and only then consider applying `20261214130000_deriv_oauth_token_vault.sql` to production.

## Explicitly not done

- No `supabase db push`.
- No `apply_migration`.
- No direct INSERT/DELETE against `supabase_migrations.schema_migrations`.
- No marking of `20261211123128` as applied or reverted.
- No deployment of Deriv Edge Functions.
- No production schema mutation.

This report is an investigation record, not authorization to alter production migration history.
