# Ricom release blockers — 30 December 2026

## Current verdict

**Not ready for a public customer trading release or unattended automated trading.** The repository build and the currently deployed Deriv OAuth functions provide a useful foundation, but several product, execution, and deployment gates remain open.

A controlled research/demo beta can be considered only after the public Cloudflare deployment is confirmed and the customer-facing demo path is smoke-tested. Do not enable real-money execution or unattended bots on the evidence currently available.

## Verified current state

- GitHub PR #51 is merged into `main`.
- GitHub Actions for merge commit `711986e121410ff9f5f6fda074859850a8f6f7af` completed successfully. Its steps include `npm ci`, high-severity dependency audit, strategy tests, Deriv OAuth type-checks, token-vault tests, and `npm run build`.
- Supabase project `ffirxihotcxhiavxznwl` is healthy.
- Supabase reports `deriv-oauth-config`, `deriv-oauth-start`, `deriv-oauth-exchange`, `deriv-oauth-status`, and `deriv-trade` as ACTIVE.
- The remote migration ledger includes `deriv_oauth_token_vault` and `deriv_trading`; the OAuth vault, pending-state, exchange-limit, and trade tables are present.
- The Deriv token vault is user-keyed, encrypted server-side, and has no browser-role table access. The OAuth exchange uses one-time state and PKCE; status and trade handlers retrieve the authenticated customer's own vault row.
- The current OAuth exchange stores the token first; the status function then calls Deriv to verify and cache that customer's account list. This has not yet been verified with a real customer OAuth round-trip.
- The public Cloudflare Worker deployment was not independently verified. The GitHub workflow is a CI build, not a Cloudflare deployment workflow.
- The remote vault and trade tables currently report zero rows; no connected customer or completed broker execution is evidenced by the database snapshot.

## P0 — customer trading access and authorization

1. **Customer trading UI is admin-only.** In `src/App.tsx`, the Live trading navigation item is only added when `isAdmin` is true, the Live trading page is rendered only for admins, and `DerivTradingDesk` is not mounted for non-admin customers. Non-admin users can see the Deriv connection component in Settings, but cannot reach the trading desk. This does not meet the per-customer Deriv account architecture.
2. **The backend does not enforce subscription entitlement.** `deriv-trade` authenticates the user and uses that user's token, but its trading gate is global (`DERIV_TRADING_ENABLED`) rather than a server-side check for an active entitled subscription. If the global flag is enabled, a signed-in customer with a connected Deriv account may reach the endpoint without a paid-plan entitlement. Do not rely on hidden UI controls.
3. **No end-to-end OAuth proof.** All five functions being ACTIVE does not prove the Deriv app's registered callback exactly matches `DERIV_OAUTH_REDIRECT_URI`, that Deriv accepts the requested `trade` scope, that the browser returns to the deployed Worker, or that token exchange and account listing succeed. A successful customer test is still required.
4. **No customer disconnect/revocation workflow is exposed.** Token expiry is handled as a reconnect case, but the current Settings component does not offer a clear disconnect/revoke action or customer-facing consent status history.

**Gate:** Keep execution globally disabled until a non-admin test customer can authorize their own demo account, return to the deployed site, see only their own accounts, obtain a quote, and complete a demo contract. Then add server-side plan entitlement enforcement before exposing trading to customers.

## P0 — order safety and lifecycle

1. **Ambiguous buy outcomes can be retried with a new request ID.** The client creates a new UUID per quote. The database uniqueness constraint prevents reuse of the same request ID, but it does not identify a repeated user intention across a new quote after a timeout. The UI warns the user to check Deriv before retrying, but this is not a full idempotent recovery flow.
2. **Unknown orders are not reconciled.** The trade handler records an ambiguous failed buy as `unknown`; the status path refreshes open contracts but does not reconcile unknown requests against Deriv transaction history. This can leave the local ledger uncertain and make safe retries difficult.
3. **Open-contract monitoring is polling-based and incomplete.** The status handler checks a limited number of open contracts when requested. No durable background reconciliation, alerting, or complete broker transaction reconciliation is evidenced.
4. **No close/sell control is implemented in the visible trading desk.** The desk offers Rise/Fall quote and buy actions and displays history; it does not expose a contract close workflow.
5. **Risk controls are basic.** The server validates symbol, contract type, stake, duration, account ownership, a global trading flag, a live flag, and a daily exposure/loss cap. It does not show a complete per-account equity percentage cap, maximum open contract count, consecutive-loss cooldown, market-specific allowlist, or stale-quote policy across the whole strategy-to-order path.
6. **No automated bot execution loop is evidenced.** The current trading desk is manual quote-and-confirm. It is not a hands-off Build Bot or Spriggo Special execution engine.

**Gate:** Demo-only execution; implement request-intent idempotency and unknown-order reconciliation; test timeout, duplicate-click, disconnect, expiry, and partial-persistence cases; then independently review the risk engine. Keep real-money and unattended execution off.

## P1 — commercial access and payments

- The Plans & billing page explicitly says payments are not live and checkout controls are disabled.
- The live billing schema is KES-only (`amount_kes`, `currency = 'KES'`) and the provider constraint is Flutterwave, Pesapal, or manual. It does not yet support the planned global USD billing model or all planned payment options.
- There is no verified payment-provider checkout, signed webhook flow, idempotent payment confirmation, refund/dispute handling, cancellation flow, or subscription activation from provider confirmation.
- The trading endpoint currently lacks the server-side subscription entitlement check described above.

**Gate:** Do not advertise paid subscriptions or activate customer trading entitlements until billing and entitlement checks are implemented and tested.

## P1 — production deployment and operations

- GitHub Actions builds and tests `main`, but the workflow does not deploy to Cloudflare.
- The Cloudflare Worker URL and current deployed asset version were not verified during this audit.
- No production smoke test, uptime/error alerting, rollback drill, or staged deployment evidence is available.
- The workflow type-checks the four existing Deriv functions but omits the newly added `deriv-oauth-config` function. Add it to the Deno check list.
- The repository's older `docs/PRODUCTION_READINESS_AUDIT.md` is dated 14 December and contains stale statements that Deriv OAuth functions and migrations are absent. It should not be used as the current deployment status.

**Gate:** Add/verify Cloudflare deployment automation or document the manual deployment, deploy the exact tested `main` commit, and run public-site smoke tests for sign-in, OAuth callback, Settings, and account status. Add `deriv-oauth-config` to CI type-checking.

## P1 — Supabase security advisories

The current Supabase security advisor reports:
- Leaked-password protection is disabled. Enable it before public password-based onboarding.
- Three authenticated-executable SECURITY DEFINER functions: `ricom_admin_overview()`, `ricom_presence_heartbeat()`, and `ricom_presence_offline()`. These may be intentional, but their caller identity checks and grants must remain reviewed; do not revoke them mechanically.
- Six RLS-enabled tables without policies, including the OAuth vault and trade tables. The current design intentionally grants service-role access only; verify anon/authenticated table privileges remain revoked. These INFO findings are not, by themselves, evidence of a data leak.

## P1 — research claims and paper-trading limitations

- Strategy rule tests measure historical directional follow-through; that is not proof of positive expected value or profitability.
- The current strategy engine and short rolling market sample do not establish out-of-sample performance, payout-aware expectancy, drawdown, or robustness across market regimes.
- The $10,000 paper wallet is local browser storage, not a server-authoritative multi-device ledger or an exact Deriv contract payout simulator.
- Martingale/reverse-Martingale research changes in PR #53 remain in an open draft PR and are not part of `main`. PR #53 also contains stale statements about the old owner-PAT execution path; it must be rebased and reviewed against the customer-scoped implementation before any merge.

## Release sequence

1. Confirm the deployed Worker is serving the exact current `main` commit.
2. Run a complete customer OAuth round-trip on a test Ricom user and a Deriv demo account.
3. Verify the account list is scoped to that customer and no token reaches the browser.
4. Add backend subscription entitlement checks and make the customer trading UI available only after that gate is in place.
5. Test demo quote/buy/settlement, duplicate requests, timeouts, disconnects, and unknown-order recovery.
6. Keep real-money execution, autonomous bots, and paid checkout disabled until their separate controls and operational processes pass review.

**Current safe positioning:** research workspace and paper/demo simulation only. Do not claim that the autonomous Deriv bot, commercial checkout, or real-money customer trading is production-ready.
