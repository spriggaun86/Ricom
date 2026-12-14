# Ricom production-readiness audit

**Audit date:** 14 December 2026  
**Target release:** Controlled demo beta; date subject to release gates  
**Broker priority:** Deriv only. Pocket Broker is out of scope.  
**Overall verdict:** **Not approved for real-money trading.** A controlled research/demo beta is achievable sooner, but a live autonomous trading bot is not.

## Executive summary

Ricom currently has a useful strategy-research workspace, a public Deriv market-data feed, twelve candle-rule evaluators, account-scoped strategy history, a local $10,000 paper wallet, and a Groq-backed Spriggo chat function. The database has row-level security on the reviewed public application tables and a private role table for administrators.

The important distinction is that Ricom is **not yet a broker-connected trading bot**. It does not authenticate a Deriv trading account, request a trade proposal, place a real order, monitor an open contract, close a live deal, or reconcile the broker's account balance. The current paper-trading desk is local simulation only.

The admin console has now been expanded with database-backed user and platform metrics, online-presence tracking, Deriv execution status, and an evidence-ranked strategy suggestion panel. It deliberately reports real Deriv deal counts as unavailable until authenticated execution exists.

## What is implemented

| Area | Current state | Notes |
|---|---|---|
| Frontend | Implemented | React, TypeScript and Vite; responsive dark/warm interface. |
| Authentication | Partial | Supabase Auth is wired; production email delivery and OTP template still need verification. |
| User data | Implemented foundation | Reviewed public tables have RLS enabled; user-owned strategies and test history. |
| Admin roles | Implemented foundation | Private `user_roles` table and server-side `is_ricom_admin()` check. Database currently has 2 admin role records. |
| Online users | Newly implemented | Signed-in users heartbeat every 30 seconds; admin count treats a user as online for 90 seconds after last heartbeat. |
| Admin metrics | Newly implemented | Admin-only RPC returns registered users, online users, active subscriptions, strategy tests, active simulations and admin-account count. |
| Deriv market data | Read-only | Public WebSocket feed for active symbols, historical ticks, live ticks and available contract types. |
| Deriv OAuth | Code foundation merged, not deployed | PRs #26–#28 and #31 are merged. PKCE callback, server-side one-time state, encrypted token vault and Settings status UI are in main. Live Supabase inspection on 14 Dec shows only `spriggo-chat` is deployed; the three Deriv functions are absent, and the token-vault migration is not in the remote ledger. Initial OAuth requests `account_manage` only; account listing and authenticated WebSocket access remain disabled. |
| Strategy rules | Implemented, research-grade | EMA, SMA, RSI, MACD, Bollinger, Stochastic, breakout, ATR breakout, inside bar, engulfing, candle streak and Donchian. |
| Strategy history | Implemented | Supabase-backed historical rule-test records and CSV export. |
| Paper trading | Implemented, local only | $10,000 virtual wallet, long/short simulation, stop/target checks and local browser persistence. |
| Paper-wallet validation | Hardened | Restored balances, positions, units and P/L are validated; close accounting is idempotent. |
| Spriggo chat | Implemented foundation | Edge Function authenticates users, validates context and uses a shared database rate limiter. Requires valid Groq and Supabase server secrets. |
| Payments | Not implemented | UI lists planned options, but checkout and payment verification are disabled. |
| Real Deriv orders | Not implemented | No authenticated trading or live-deal records exist. |

## Critical blockers before real-money trading

### P0 — Deriv authenticated execution

**Missing**
- Deploy and configure the Deriv OAuth foundation already present in main: reconcile/apply its migration, register the Deriv OAuth app, configure secrets and deploy the Edge Functions.
- Upgrade authorization to the required `trade` scope only when the demo execution controls are ready; Deriv requires this scope for Options account listing and authenticated WebSocket OTP.
- A verified demo-account session. The current OAuth link requests `account_manage` only and is not an authenticated trading session.
- Provider-side revocation/disconnect handling; Deriv access tokens have no refresh token and require reauthorization on expiry. Never store tokens in browser storage.
- Account identity, currency, balance and account-mode verification.
- Contract proposal/quote requests and validation of symbol, contract type, duration, stake, payout and expiry.
- Explicit user confirmation before any order is submitted.
- Order placement, returned contract/deal identifiers and persistent deal records.
- Open-contract subscription, status updates, close/sell handling and final settlement.
- Reconciliation against Deriv's authoritative transaction and account records.
- Idempotency keys, retry rules, duplicate-order protection and disconnect recovery.
- A server-side emergency stop/kill switch and per-account trading limits.
- A complete audit trail of authorization, proposals, orders, fills, closes, failures and operator actions.

**Release gate:** First complete a demo-account-only end-to-end execution test. Real-money mode must remain hidden and disabled until demo execution, reconciliation, failure recovery and risk controls pass repeatable tests.

### P0 — Risk engine and trade lifecycle

**Missing**
- Maximum stake as a percentage of account equity, maximum open exposure and daily loss limits.
- Maximum consecutive losses, cooldown rules and a daily stop condition.
- Contract-specific payout and loss calculations before order confirmation.
- Protection against stale prices, price gaps, delayed quotes and market suspension.
- A consistent risk decision shared by the UI, strategy engine and server-side order gateway.
- A kill switch that blocks new orders and safely handles existing open contracts.

**Release gate:** The server must reject any order that violates account, symbol, stake, exposure, loss or freshness limits—even if a browser client is modified.

### P0 — Strategy validation

The current strategy engine measures historical directional follow-through. That is not the same as a profitable trading strategy or a reliable prediction.

**Missing**
- True time-based OHLC candle construction with market-specific candle intervals; the current engine groups observations into three-value candles.
- Larger, persisted historical datasets instead of relying on a short rolling live-tick buffer.
- Train/test separation, walk-forward validation and out-of-sample evaluation.
- Payout-aware expected value, win/loss distribution, drawdown, expectancy and risk-adjusted performance.
- Transaction costs and execution assumptions: payout, spread where relevant, slippage, latency and rejected orders.
- Regime detection, volatility filters, trend/chop filters and multi-timeframe confirmation.
- Parameter sensitivity tests and overfitting controls.
- Confidence calibration and minimum sample-size rules for each recommendation.

**Release gate:** A strategy must be tested on unseen data and realistic contract economics. A high historical follow-through percentage alone must never activate trading.

### P0 — Paper trading is not a live ledger

The $10,000 paper wallet is stored in the current browser's local storage. It is not a shared account ledger and does not represent Deriv's contract payout model.

**Missing**
- Server-side paper accounts and synchronized balances/history across devices.
- Contract-specific stake, payout, expiry and settlement calculations.
- Fees, spread/slippage and latency assumptions where applicable.
- Immutable transaction ledger and reconciliation tests.
- Multi-device concurrency protection and server-authoritative wallet updates.

### P1 — Admin console and operations

**Implemented in this pass**
- Secure heartbeat table and functions.
- Admin-only overview RPC; anonymous users cannot execute it.
- Live online-user count based on unique signed-in accounts seen within 90 seconds.
- Registered-user, active-plan, strategy-test, active-simulation and admin-role counts.
- Clear separation between public Deriv market data and authenticated broker execution.
- Evidence-ranked strategy suggestions with an action to load the suggested rule into the strategy builder.

**Still missing**
- Admin audit log for sign-ins, role changes, settings changes, billing events and trading actions.
- User support tools, account suspension and access-revocation workflows.
- Broker connection health, order queue, failed-order queue and incident timeline.
- Real open-deal table, which depends on authenticated Deriv execution.
- Per-admin permissions rather than a single all-powerful admin role.
- Alerting for unusual logins, repeated order failures, rate-limit abuse and platform downtime.

The current online metric counts one unique user account once even if the same account is open on several devices. It is a recent-heartbeat estimate, not an exact count of physical people.

### P1 — Spriggo AI

The existing chat Edge Function calls Groq and uses a shared database rate limiter. It is a conversational research assistant, not an autonomous order executor.

**Missing**
- An admin-specific operating mode with a carefully defined permission boundary.
- A structured recommendation response (rule, parameters, evidence window, sample size, confidence caveats and invalidation conditions).
- Server-side verification of the market snapshot used for any recommendation.
- Persistent recommendation history and comparison against subsequent outcomes.
- Provider fallback, timeout monitoring, cost controls and alerting.
- A strict rule that AI output cannot submit, approve or increase a broker order.

The new admin recommendation panel is a deterministic first-pass ranking of the current Deriv tick sample. It is not generated by the AI model and it does not prove future profitability.

### P1 — Payments and subscriptions

The billing UI lists PayPal, M-Pesa, Chime and Flutterwave as planned options, not active checkout methods.

**Missing**
- Provider onboarding and merchant approval.
- Server-side checkout creation and signed webhook verification.
- Idempotent payment processing, refunds, disputes and subscription cancellation.
- Subscription activation only after verified provider confirmation.
- Multi-currency amounts and pricing.
- A provider-neutral billing model.

**Schema mismatch to resolve:** The current billing tables constrain transactions to KES and the providers Flutterwave, Pesapal or manual. That does not yet match the planned global payment display. Chime should not be treated as a merchant checkout gateway without confirming an eligible provider arrangement.

### P1 — Authentication and account security

**Needs verification or configuration**
- Production Supabase email template and SMTP delivery for OTP/confirmation codes.
- Password reset and expired/used OTP flows.
- Leaked-password protection is currently reported disabled in the Supabase Auth security advisor; enable it before public onboarding.
- Session revocation and device/session management.
- Rate limits and abuse controls for sign-in, OTP and account creation.
- A verified process to provision and revoke administrator roles.

### P1 — Deployment and monitoring

**Missing or not independently verified**
- Automated Cloudflare deployment from the tested main branch.
- A confirmed production build using the exact Cloudflare environment variables.
- A post-deploy smoke test against the public URL.
- Uptime monitoring, client error reporting and backend alerting.
- Database backup/restore rehearsal and migration-drift checks.
- Dependency update policy and staging environment.
- Documented rollback procedure.

GitHub Actions currently runs dependency audit, strategy tests and a production build. The workflow is a CI check; it is not evidence that the latest code has been deployed to Cloudflare.

### P2 — Product and compliance readiness

Before offering this to serious traders, add:
- Clear terms, privacy notice, data retention policy and support contact.
- Risk disclosures and clear distinction between research, paper trading and live execution.
- Jurisdiction-specific review of whether the product, signals, copy-trading or execution features require licensing or other approvals.
- Incident response, complaint handling and account deletion/export workflows.
- Accessibility, mobile-device and browser compatibility testing.
- A documented support and service-status process.

## Monday release recommendation

A Monday release can be scoped as a **research and demo/paper-trading beta**, not a real-money trading bot.

**Safe to consider for a controlled beta after final smoke tests**
- Public Deriv market data.
- Strategy builder and historical rule research.
- Saved strategies and test history.
- Local paper trading with clear simulation labels.
- Spriggo chat if its server secrets and production CORS configuration are verified.
- Admin console metrics and research suggestions.

**Keep disabled**
- Real Deriv order placement.
- Automated trading or unattended execution.
- Deposits, withdrawals and paid subscriptions.
- Any claim that strategy suggestions are guaranteed or proven profitable.

## Release acceptance checklist

Status as of 14 December 2026. "Verified" means checked directly; "by inspection" means read from the code or the live
schema but not exercised end to end. Items marked open need a person with dashboard access (see [RUNBOOK.md](RUNBOOK.md)).

- [ ] Confirm both owner accounts can sign in and see the Admin Console. *(open: needs the owners)*
- [x] Non-admin accounts cannot call the admin overview RPC. *(by inspection: the function raises 42501 unless the caller has an admin role row; `anon` has no execute privilege)*
- [ ] Confirm online count rises on sign-in and expires after heartbeat stops. *(open: needs a live session)*
- [x] Deriv feed reconnects and rejects invalid/stale ticks. *(invalid ticks are rejected and quotes expire after 30 s without a live tick; unit-tested. Reconnect itself was not exercised against Deriv.)*
- [x] Run all twelve strategy-rule regression tests. *(covered by the CI test job)*
- [x] Paper wallet restore, malformed storage, concurrent close and stop/target behaviour. *(restore, malformed storage and idempotent close are unit-tested; cross-tab sync and the stale-quote guard were added but not browser-tested)*
- [ ] Verify Spriggo Edge Function secrets, JWT enforcement, CORS and rate limits. *(JWT, CORS and rate limiting verified by code review; `ALLOWED_ORIGINS` is now configurable; secrets must be confirmed in Supabase)*
- [ ] Configure Supabase OTP email delivery and enable leaked-password protection. *(open: dashboard settings)*
- [x] Latest CI run is green. *(re-check after each merge)*
- [ ] Deploy to Cloudflare and run a production smoke test. *(`scripts/smoke.mjs` and the smoke workflow are ready; run after deploy)*
- [x] Keep real-money execution and payments disabled until their separate release gates pass.

### Hardening completed in the 14 December pass

- CSV export writes a real UTF-8 byte-order mark; safe-disconnect now fails closed when its status read fails.
- Guest tests and strategies persist for the browser session; paper wallet syncs across tabs and re-checks storage before opening a position.
- Live quotes expire when ticks stop; paper orders and live-mode tests refuse stale or disconnected data.
- Password reset, resend-code and recovery flows; accessible sign-in dialog.
- Error boundary, Cloudflare security headers (CSP, frame, referrer, HSTS), noscript fallback.
- Client-side 5,000-observation cap that matches the database constraint.
- Baseline migration files are present, but the remote migration ledger has unresolved drift. Do not run production `db push` or assume a clean staging reset until the reconciliation report is followed.
- Post-deploy smoke script, hourly uptime workflow, and an operations runbook.

## Audit conclusion

Ricom is progressing toward a credible strategy-research product, and the admin/presence foundation is now stronger. It is not yet a “perfect trading bot” and should not be marketed as one. The largest remaining work is authenticated Deriv demo execution, a server-authoritative risk and trade lifecycle, realistic strategy validation, global billing infrastructure and production operations. These are core financial-system features, not cosmetic finishing touches.


## 14 December 2026 hardening and release status

The production-hardening PR was merged as commit 05c777c. The post-merge GitHub workflow completed successfully with strict npm ci, zero high-severity audit findings (0 vulnerabilities), 42 tests passing across 6 files, and a successful TypeScript/Vite production build. package-lock.json is committed.

The auth flow now includes signup-code resend, password-reset email, password-recovery update, keyboard dialog focus handling, and robust request error cleanup. The application has a global render error boundary. Cloudflare static security headers are shipped from public/_headers, and a post-deploy smoke workflow is included.

The spriggo-chat Edge Function was deployed after merge as version 7; Supabase reports ACTIVE and verify_jwt=true, and its deployed source matches main.

**Still not production-verified:** the Cloudflare preview bot is showing a stale earlier build and has not provided a current preview URL. This environment could not resolve the production workers.dev hostname, so a live browser/smoke test was not completed. Verify the Cloudflare production deployment and run the documented smoke test after the deployment finishes.

**Remaining hosted security gates:** Supabase leaked-password protection is still disabled, and the private schema must be confirmed excluded from PostgREST exposed schemas. Production SMTP, signup/recovery templates, Site URL and redirect allowlist also need a real account test. The migration ledger differences are documented in SUPABASE_SECURITY_REVIEW.md; do not run production db push without reconciling them.

Ricom remains a research/demo/paper-trading beta. Authenticated Deriv execution, broker-side risk enforcement, live-deal reconciliation and payment verification are not implemented. Do not enable real-money trading or checkout.


## 14 December 2026 follow-up — research validation and broker boundary

This section supersedes older statements above that describe time-aligned candles, chronological validation, or payout-aware research as wholly missing. The older sections remain useful for broader release context, but their status descriptions were not refreshed after the subsequent research-engine merges.

### Research capabilities now present on main

- **Time-aligned OHLC construction:** `buildTimeCandles` groups ticks into timestamp-aligned intervals and preserves empty intervals as explicit gaps. It does not silently join observations across missing intervals.
- **Payout-aware historical simulation:** the candle backtest supports a stake and net payout-rate assumption, reports wins/losses/ties, win rate, gross/net result, stake total, return on stake, drawdown and expectancy. It is a simplified research model, not a broker execution simulator.
- **Current public proposal quote:** the research UI can request a public Deriv CALL/PUT proposal and derive the current net payout rate from the quoted ask price and payout. The quote is a current snapshot; it is not historical payout data for each past entry. Manual payout assumptions remain available.
- **Chronological out-of-sample split:** the test period begins after the final training candle closes. A signal from the last training candle cannot be counted as an out-of-sample result.
- **Statistical context:** the report includes break-even decisive win rate, observed decisive win rate, edge versus break-even and a 95% Wilson interval. The interval assumes independent outcomes; overlapping or correlated trades can make it overconfident.
- **Transport and admin clarity:** public proposal quotes and public market data are explicitly distinguished from authenticated account sessions, contract purchases, deal monitoring and live reconciliation.

### What remains missing — do not infer execution readiness

- The OAuth authorization code path is now implemented in main (PKCE, server-registered one-time state, encrypted server-side token vault, and a Settings status panel), but it is not deployed or usable in production yet.
- The initial OAuth flow requests only `account_manage`; it deliberately does not request `trade`, list Options accounts, or request an authenticated WebSocket OTP. There is still no authenticated demo account session.
- No account balance or open-contract feed is read from an authenticated account.
- No order purchase, live deal monitoring, close/sell, settlement or transaction reconciliation exists.
- No server-authoritative order gateway, idempotent order lifecycle, account-level risk limits or broker-side emergency stop exists.
- The current proposal quote is public research data only. It does not authorize or submit a trade.
- The local paper wallet and safe-disconnect watchdog do not protect or close a real Deriv contract.

### Research-model limitations

The payout-aware backtest is a screening tool. It uses a current payout quote (or a manual assumption) as a proxy for historical contract economics and does not model historical payout changes, spread, slippage, latency, rejected orders, market suspension or quote movement between signal and execution. Wilson confidence bounds are not adjusted for serial dependence or overlapping signals. A positive historical edge is not evidence of future profitability and must never trigger live trading automatically.

### Verification snapshot after PRs 18–21

The latest recorded CI verification after the research and admin-status changes passed 63 tests, the TypeScript/Vite production build, and dependency audit with zero high-severity vulnerabilities. This is repository CI evidence, not proof of a successful Cloudflare deployment or a live Deriv account connection. Re-run CI after later changes and complete the hosted smoke test independently.


## 14 December 2026 follow-up — Deriv OAuth foundation and migration gates

### OAuth work merged to main

- **PR #26:** authenticated `deriv-oauth-start` and `deriv-oauth-exchange` Edge Functions; ten-minute one-time state hash bound to the signed-in Ricom user; per-user rate limit; AES-256-GCM encrypted access-token vault with user-bound additional authenticated data; token never returned to the browser.
- **PR #27:** Settings callback integration, authenticated status endpoint, one-time PKCE callback consumption, connection status display, and frontend build-variable gates.
- **PR #28:** removed the initial Options account-list request and kept the OAuth scope at `account_manage`. Deriv documents `trade` as required for Options account listing and authenticated WebSocket OTP. Ricom deliberately withholds that scope until the demo execution controls are ready.

All three PRs passed the repository CI checks, including npm audit, strategy tests, Deno type checks, token-vault regression tests and the production build. This is code/CI verification, not a production deployment or a live Deriv account test.

### Hosted deployment is still blocked

- The OAuth token-vault migration `20261214130000_deriv_oauth_token_vault.sql` is in the repository but is not applied to Supabase.
- `deriv-oauth-start`, `deriv-oauth-exchange` and `deriv-oauth-status` are not deployed. The only currently listed Edge Function is `spriggo-chat`.
- The Deriv OAuth client ID, exact HTTPS redirect URI and fresh 32-byte encryption key have not been configured as Supabase secrets; the public client ID and callback URL are also not configured as Cloudflare build variables.
- The Connect button therefore remains disabled until the provider registration and deployment gates are complete.
- The current OAuth token does not request `trade`; it cannot list Options accounts or obtain an authenticated WebSocket OTP. Do not describe this as a connected trading session.

### Migration history

The remote ledger has three repository migrations whose schema effects are present but whose versions are not recorded as applied, plus an extra `20261211123128` admin-presence record sharing a name with the later repository migration. The live schema, RLS policies, table grants and key function definitions were inspected read-only. The exact findings and safe repair sequence are in [MIGRATION_HISTORY_RECONCILIATION.md](MIGRATION_HISTORY_RECONCILIATION.md).

No production migration repair, `db push`, or direct ledger edit was performed. Reconcile the history before applying the OAuth vault migration or deploying the functions that depend on it.

### Current release boundary

Ricom remains a research/demo/paper-trading beta. OAuth code is present but hosted account authorization is not operational. Authenticated WebSocket access, account listing, order placement, open-contract monitoring, close/sell, deal reconciliation, server-authoritative broker risk checks and payments remain unavailable. Real-money trading and checkout must stay disabled.

## Live deployment verification — 14 December 2026

A read-only check of the connected Supabase project confirmed:

- The remote migration ledger still contains 11 entries and does not contain `20261214130000_deriv_oauth_token_vault`.
- Only `spriggo-chat` is currently deployed as an Edge Function. `deriv-oauth-start`, `deriv-oauth-exchange`, and `deriv-oauth-status` are not deployed.
- The current live schema has no `deriv_oauth_vault`, `deriv_oauth_pending`, or `deriv_oauth_exchange_limits` tables.
- The billing schema is still KES-only: `payment_transactions.amount_kes` is required and `currency` is constrained to `KES`. The UI's USD prices are not yet backed by a currency-neutral payment ledger.
- Supabase security checks currently report leaked-password protection disabled and three authenticated-executable SECURITY DEFINER functions: `ricom_admin_overview()`, `ricom_presence_heartbeat()`, and `ricom_presence_offline()`. These functions were previously reviewed and contain caller identity/admin checks; do not revoke them mechanically. Enable leaked-password protection if password authentication is enabled.
- The remote ledger still has three repository migrations missing from history and an unresolved duplicate admin-presence version, as detailed in `MIGRATION_HISTORY_RECONCILIATION.md`.

No schema mutation, migration repair, secret change, Edge Function deployment, or provider authorization was performed during this verification.

**Current release gate:** reconcile migration history using a backed-up, reviewed process; test and apply the Deriv vault migration; configure secrets and deploy the three functions; then run a hosted Deriv OAuth smoke test. Separately, implement the forward-only currency-neutral billing migration before enabling checkout. Keep authenticated trading and all real-money execution disabled.


## Follow-up verification — OAuth and research-engine hardening

- **PR #34 merged:** pending Deriv OAuth sessions now validate the PKCE verifier and 64-character state format before exchange, require a safe-integer expiry and reject the exact expiry boundary. The OAuth builder defaults to `account_manage` only; requesting `trade` requires an explicit future code change. Base64URL encoding of PKCE material is covered by the existing verifier/challenge tests.
- **PR #35 merged:** the engulfing-candle rule now waits for its required previous candle before evaluating. This prevents the historical backtest loop from dereferencing an undefined previous candle on its first iteration.
- The PR #35 CI run completed successfully: dependency audit, strategy engine tests, Deriv Edge Function type-check, token-vault tests and production app build all passed. The post-merge main-branch CI run also completed successfully.
- These checks validate repository code only. They do not prove the Cloudflare Worker is deployed or that a Deriv OAuth connection works against a live user account.

### Deployment status clarification

The Cloudflare Workers Builds check associated with main commit `466ea78b056feb74b7423ed9d867a3c2a0ddfd62` reported **failure**, even though that commit's GitHub Actions build passed. Later main-branch GitHub CI runs passed, but a successful Cloudflare production deployment has not been independently confirmed from the available deployment evidence. Treat the hosted deployment and public smoke test as still open until the Cloudflare dashboard shows a successful production build and the smoke test passes.

### Next engineering sequence

1. Resolve the Supabase migration-ledger drift using a backup and reviewed reconciliation; do not run a blind production `db push`.
2. Apply and verify the Deriv token-vault migration, then configure the exact OAuth secrets and deploy the three OAuth Edge Functions.
3. Complete a hosted OAuth smoke test while keeping the scope at `account_manage`.
4. Design and test a demo-only authenticated account session and broker-authoritative risk gateway before considering any trade permission.
5. Keep live execution, customer deposits and checkout disabled.


## Admin research lab prototype — 14 December 2026

A separate owner-only Admin Research Lab prototype is available on branch `feat/admin-research-lab`.

- It compares three moving-average parameter profiles over one deterministic synthetic price series.
- Every profile uses the same price path, entry/exit horizon convention and directional outcome rule. There is no admin-specific payout, fill quality, hidden signal or customer outcome manipulation.
- It is read-only and local to the browser session: it does not call Supabase, Deriv, broker order endpoints, wallets or payment services.
- Navigation and render are both gated by the existing `is_ricom_admin()` result.
- The UI carries an explicit experimental / not-for-production warning and states that its synthetic follow-through is not live-market accuracy or a profitability estimate.
- The session log is deliberately labelled as local and non-tamper-proof. A production audit trail still requires a reviewed server-side append-only audit table and authenticated RPCs; do not imply that this prototype provides one.
- The existing risk gate remains universal and live execution remains hard-blocked. Admin status does not bypass stake, loss, freshness or emergency-stop controls.

The prototype has pure helper functions and regression tests for deterministic input generation, cohort evaluation and malformed input rejection. It is a research UI only; do not use its output to make customer-facing performance claims.
