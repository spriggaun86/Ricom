# Deriv trading (owner only)

Manual Rise/Fall trades from the Live trading tab, for one owner account. No automated trading.
Not yet tested against Deriv: response fields must be confirmed on demo before going live.

## Supabase Edge Function secrets
- `DERIV_PAT`: a new Personal Access Token with trade scope. Never commit or paste it elsewhere.
- `DERIV_APP_ID`: your Deriv application ID.
- `DERIV_OWNER_USER_ID`: your Ricom user ID (must also be an admin).
- `DERIV_TRADING_ENABLED`: `true` to allow trades. Anything else is the kill switch.
- `DERIV_LIVE_ENABLED`: leave unset until demo testing passes.
- `DERIV_MAX_STAKE` (default 1), `DERIV_MAX_DAILY_LOSS` (default 5, UTC day, per mode).

## Order
1. Apply `20261230052700_deriv_trading.sql` only (no blind `db push`; see MIGRATION_HISTORY_RECONCILIATION.md).
2. Deploy `deriv-trade` with JWT verification on.
3. Demo: quote, buy, win and loss settle, limit blocks, balance matches Deriv.
4. Only then set `DERIV_LIVE_ENABLED=true`.

A trade marked `unknown` keeps counting against the limit: check it in Deriv, then correct the row.
