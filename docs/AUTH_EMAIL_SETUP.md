# Sign-up email delivery (fixing "the code never arrives")

## What the logs showed (Supabase project `ricom`, 2026-12-15)
- Every auth email is sent from `noreply@mail.app.supabase.io`: the **built-in Supabase mailer**, which is for testing only.
  - It delivers **only to email addresses of members of the Supabase organization team**; any other address is refused with `Email address not authorized`.
  - It has a very low hourly send limit and no delivery guarantee (often lands in spam).
- Only 3 accounts exist and all are team/test addresses, which is why testing "worked" while real users get nothing.
- The one recent confirmation was completed by clicking a **link** (`GET /auth/v1/verify`), not by entering a code. The app asks for a six-digit code, so the template that is live is very likely the default link-only template, which has no `{{ .Token }}`.
- A repeat sign-up with an already-registered address returns success but sends no email. The app now detects that and says so.

## Fix (dashboard only; cannot be done from code)
1. **Custom SMTP** - Authentication -> Emails -> SMTP Settings. Use a transactional provider (Resend, Brevo, Postmark, SendGrid, AWS SES). Verify a sending domain (SPF + DKIM, ideally DMARC) and use a `From` such as `no-reply@<your-domain>`. Without a verified domain, Gmail will spam-folder or reject the mail.
2. **Templates** - Authentication -> Emails -> Templates:
   - "Confirm sign up": paste `supabase/templates/confirmation.html` (contains `{{ .Token }}`, the six-digit code).
   - "Reset password": paste `supabase/templates/recovery.html`.
3. **URL configuration** - Authentication -> URL Configuration: set **Site URL** to the production origin (`https://ricom.mrcarguy254.workers.dev` or the custom domain, not `localhost`) and add that origin (plus any preview origin you use) to **Redirect URLs**.
4. **Rate limits** - Authentication -> Rate Limits: raise the email-per-hour limit once custom SMTP is active.
5. **Test with a non-team Gmail address**: sign up, confirm the code arrives within about a minute, enter it, sign out, request a password reset, set a new password. Check Authentication -> Logs for `mail.send` and the SMTP provider's dashboard for delivery.

## App behaviour (this PR)
- Sign-up with an address that already has an account now says so instead of claiming a code was sent.
- The confirmation message names the address and mentions the spam folder.
- "Resend code" has a 60 s cooldown so users do not trip the provider's rate limit.
