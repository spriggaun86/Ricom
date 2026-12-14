# Deriv OAuth connection setup

This is the server-side foundation for connecting a signed-in Ricom user to Deriv. It exchanges the one-time authorization code, encrypts the access token with AES-256-GCM, and stores it in a service-role-only table. The response never contains the access token. Initial linking requests only `account_manage`; it does not list accounts or request an authenticated WebSocket URL.

## Required provider setup

1. Register Ricom as an OAuth 2.0 application in Deriv.
2. Set the registered HTTPS redirect URI to the exact Ricom callback route. The same URI must be configured in the frontend and in Supabase.
3. Select only the OAuth scopes required for the features being enabled. Ricom's initial account-linking screen requests `account_manage` only; the `trade` scope is deliberately withheld until a separate, reviewed demo execution workflow is ready. Do not request payment scope for this connection.
4. Record the Deriv client ID. Do not put a client secret or token in frontend code.

Deriv's current OAuth guide documents the authorization-code + PKCE exchange with `client_id`, `code`, `code_verifier`, and `redirect_uri` in the form body. It does not document a client-secret parameter for this flow. Re-check Deriv's official OAuth guide if its registration flow changes.

## Supabase Edge Function secrets

Configure these in Supabase Dashboard → Edge Functions → Secrets (or the equivalent project secrets page):

- `DERIV_OAUTH_CLIENT_ID`: registered Deriv OAuth client ID.
- `DERIV_OAUTH_REDIRECT_URI`: exact HTTPS callback URI registered with Deriv.
- `RICOM_DERIV_TOKEN_ENCRYPTION_KEY`: a fresh base64-encoded 32-byte random key.
- Existing project-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` must be available to the function runtime.
- `ALLOWED_ORIGINS` (optional): comma-separated exact HTTPS origins for the production Ricom domain. The workers.dev origin and local development origins are already allowed.

Generate the encryption key locally with a cryptographically secure generator, for example:

```sh
openssl rand -base64 32
```

Copy the result directly into the Supabase secret field. Never paste it into chat, commit it, add it to a `.env` file tracked by Git, or use the same key for another environment. Keep a secure offline backup: losing this key makes stored Deriv tokens unrecoverable. Rotating it requires decrypting and re-encrypting every stored token before replacing the old key.

## Cloudflare frontend build variables

Add these as Cloudflare build variables for the Ricom frontend (they are public OAuth application configuration, not secrets):

- `VITE_DERIV_OAUTH_CLIENT_ID`: the registered Deriv OAuth client ID.
- `VITE_DERIV_OAUTH_REDIRECT_URI`: the exact registered HTTPS callback URI. It must match `DERIV_OAUTH_REDIRECT_URI` in Supabase exactly.

Do not add the encryption key or service-role key to Cloudflare frontend variables. The Connect button stays disabled until the public client ID and HTTPS redirect URI are configured.

## Deployment order

1. Review and apply migration `20261214130000_deriv_oauth_token_vault.sql` only after reconciling the project's existing migration history. Do not run a blind `db push`.
2. Configure the secrets above.
3. Deploy `deriv-oauth-start`, `deriv-oauth-exchange`, and `deriv-oauth-status` with JWT verification enabled.
4. Verify all three functions are active and that unauthenticated requests with an allowed Ricom Origin receive 401.
5. Before redirecting to Deriv, the frontend must call `deriv-oauth-start` with the generated CSRF `state` using the signed-in Supabase session. The function stores only its SHA-256 hash, binds it to the authenticated user, and expires it after ten minutes.
6. Complete frontend callback integration so it consumes the pending PKCE attempt once and immediately POSTs `code`, `codeVerifier`, and `state` to `deriv-oauth-exchange` using the same signed-in Supabase session. The exchange endpoint atomically consumes the matching server-side state before contacting Deriv.
7. Test the OAuth link with a Deriv account. Confirm the token is not returned to the browser, browser roles cannot SELECT the vault table, and the UI clearly shows that account listing and trading are still disabled.
8. Provider token revocation/disconnect semantics must be implemented before calling the connection lifecycle complete.

## Security properties and limits

- The Edge Function requires a valid Supabase user JWT and resolves ownership with `auth.getUser`; it never accepts a user ID from the request.
- A database-backed limit permits at most three OAuth start/exchange attempts per authenticated user per minute.
- A one-time SHA-256 state hash is registered server-side before redirect, bound to the signed-in Ricom user, expires after ten minutes, and is atomically consumed by the exchange endpoint.
- The access token is encrypted with AES-256-GCM, a fresh 96-bit IV, and user-bound additional authenticated data before storage.
- The vault table has RLS enabled, no user-facing policies, and no table privileges for `anon` or `authenticated`. Only `service_role` can access it.
- Provider errors and credentials are not logged. Responses use `Cache-Control: no-store`.
- The initial token does not request `trade`. Deriv requires `trade` for the Options account-list endpoint and authenticated WebSocket OTP; those calls are intentionally not made until demo execution controls are approved.
- Deriv does not issue refresh tokens. On expiry or a 401, the user must authorize again.
- This does not place orders, subscribe to open contracts, close deals, reconcile transactions, or enable live trading. Live execution remains disabled.

## Not yet complete

The frontend callback is not yet wired to this endpoint. Token retrieval/decryption for authenticated broker API calls, account selection, disconnect/revocation, token expiry UX, fresh WebSocket OTP acquisition, demo-only order lifecycle, server-side risk checks, and deal reconciliation are separate work. Do not enable real-money trading.
