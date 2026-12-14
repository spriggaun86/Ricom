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

Ricom uses a Free + Pro subscription model. Planned pricing is currently displayed in the billing interface and must be reviewed for each launch market. Potential payment options include PayPal, M-Pesa, Chime (where eligible), and Flutterwave-supported cards and local methods. These are planned options, not active checkout methods; availability depends on provider coverage, merchant eligibility, and account approval. Checkout remains disabled until provider onboarding, secure server-side payment verification, webhook handling, and subscription activation are tested.

The Supabase billing foundation stores subscription status and payment transaction records. Users can read only their own records; browser clients cannot create or modify billing records. Payment verification and subscription activation must be performed by a trusted server-side provider webhook after merchant credentials are configured. Never put provider secrets or Supabase service-role keys in frontend code.

Ricom remains a simulation and strategy-research product. It does not execute broker trades or accept trading deposits.


## Security review

See [docs/SUPABASE_SECURITY_REVIEW.md](docs/SUPABASE_SECURITY_REVIEW.md) for the live RLS, grants, privileged RPC, Edge Function and migration-ledger review.
