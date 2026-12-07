# Ricom

Ricom is a strategy-building and analysis workspace. The first release is deliberately **simulation-only**: no broker orders, no deposits, no withdrawals, and no real-money execution.

## Stack

- React + TypeScript + Vite
- Supabase Auth and Postgres with Row Level Security
- Cloudflare Pages-compatible static build

## Local development

1. Copy `.env.example` to `.env.local`.
2. Add the Ricom Supabase project URL and publishable key.
3. Install dependencies with `npm install`.
4. Run `npm run dev`.

## Build

`npm run build`

## Current scope

- Email/password account access
- Private user profiles and strategy storage
- Configurable strategy parameters
- Clearly labelled synthetic demo simulation
- Per-user simulation history

Synthetic demo data is not broker data, a forecast, or evidence of a profitable strategy. Never add a Supabase secret key to browser code or commit credentials.

## Deployment

Use Cloudflare Pages with build command `npm run build` and output directory `dist`. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as build environment variables.

Ricom's current test engine evaluates user-entered sample tick sequences deterministically. It does not execute broker orders or forecast market prices.
