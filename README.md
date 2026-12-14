# Ricom

Ricom is a strategy-building and analysis workspace. The first release is deliberately **simulation-only**: no broker orders, deposits, withdrawals, or real-money execution.

## Stack

- React + TypeScript + Vite
- Supabase Auth and Postgres with Row Level Security
- Cloudflare Pages-compatible static build

## Current features

- Email/password account access with email-code confirmation and password reset
- User-owned strategy configurations stored in Supabase
- Configurable Rise/Fall rule with an observation window and directional threshold
- Deterministic testing against tick values entered by the user
- Persistent, account-scoped rule-test history for signed-in users
- CSV export of test history and the tick sequences used
- Session test limits and manual stop/reset controls
- Automated strategy-engine regression tests for validation, directional matching, and historical follow-through
- Warm charcoal and amber interface with restrained blue, purple, and green accents

The rule tester counts directional moves in each observation window, checks the configured threshold, and measures whether later values in the same supplied sequence moved in the selected direction after the configured duration. These are historical sample observations only. They are not forecasts, broker trades, or evidence of future profitability.

Guest tests and saved strategies are kept in the browser's `sessionStorage`: they survive a refresh of the tab and are discarded when the tab is closed. Signed-in test history is stored in Supabase and protected by Row Level Security.

## Local development

1. Copy `.env.example` to `.env.local`.
2. Add the Ricom Supabase project URL and publishable key.
3. Install dependencies with `npm install`.
4. Run `npm run dev`.

## Build

`npm test` runs the strategy-engine regression suite.

`npm run build` creates the production bundle.

`node scripts/smoke.mjs <url>` checks a deployed site (page, bundle and security headers).

GitHub Actions runs the dependency audit, tests, type-check and production build on pushes and pull requests, and a smoke/uptime workflow against the deployed site.

## Deployment

Use Cloudflare Pages with build command `npm run build` and output directory `dist`. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as build environment variables.

Security headers (CSP, frame, referrer and transport policies) ship from `public/_headers`. If you add a third-party service or move Supabase to a custom domain, update its `connect-src` allow-list.

See [docs/RUNBOOK.md](docs/RUNBOOK.md) for deployment, rollback, secrets and the manual Supabase settings required before public launch.

Never add a Supabase secret/service-role key to browser code or commit credentials.


## Subscriptions and payments

Ricom's initial pricing is displayed in USD:

- Free: $0
- Pro: $3.99/month or $39.99/year

The first payment integration target is Flutterwave:
- Kenyan M-Pesa collection in KES.
- Visa/Mastercard card collection.
- Card-based recurring plans; M-Pesa renewals are manual initially because Flutterwave recurring plans are card-only.

PayPal is a later international option, subject to merchant eligibility and separate integration. Chime is not listed as a checkout method because it is a US consumer banking service, not a general-purpose global merchant gateway.

**Checkout is not live.** The billing UI is a pricing and payment-method preview only. Merchant onboarding, a currency-aware billing schema, server-side checkout creation, signed webhook verification, idempotent payment processing, refund handling and subscription entitlement tests must be completed before accepting money. Do not activate subscriptions from a browser redirect or client-supplied payment status.

The current billing database foundation is KES-only (amount_kes and a currency = 'KES' constraint). Before live USD or multi-currency checkout, add and test a forward-only migration for provider-neutral amount/currency fields and provider references. Do not edit an already-applied migration.

Payment provider secrets belong only in Supabase Edge Function secrets. Never expose them in Vite/browser environment variables or commit them.

Ricom remains a simulation and strategy-research product. It does not execute broker trades or accept trading deposits.


## Security review

See [docs/SUPABASE_SECURITY_REVIEW.md](docs/SUPABASE_SECURITY_REVIEW.md) for the live RLS, grants, privileged RPC, Edge Function and migration-ledger review.
