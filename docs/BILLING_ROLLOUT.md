# Ricom billing rollout

## Product pricing

- Free: $0
- Pro monthly: $3.99 USD
- Pro annual: $39.99 USD

These are product prices, not an FX conversion. Show the customer the exact final charge currency and amount before they authorize a payment.

## Provider sequence

1. **Flutterwave first** — Kenyan merchants can collect cards and M-Pesa. Kenya's documented currency/payment mapping is KES + card/M-Pesa.
2. **PayPal later** — add after the merchant account is eligible and a separate server-side integration is tested.
3. Do not list Chime as a checkout rail. It is not a general-purpose global merchant gateway.

## Recurring billing behaviour

Flutterwave payment plans automatically bill future cycles, but the documented subscription feature is card-only. M-Pesa can be offered as a one-period payment with a manual renewal reminder; do not describe it as automatic recurring billing.

## Required implementation before live checkout

- [ ] Confirm the Ricom legal entity and beneficial owners; complete provider KYC using the correct business/owner documents.
- [ ] Verify the provider can settle to the chosen bank or mobile-money payout destination.
- [ ] Replace the KES-only payment transaction schema with a currency-neutral amount/currency model through a new forward-only migration. Preserve historical amount_kes values.
- [ ] Keep payment creation and verification server-side in Supabase Edge Functions.
- [ ] Create a unique server-generated transaction reference for every checkout.
- [ ] Verify every transaction directly with Flutterwave before changing subscription status. Check transaction ID, server-stored reference, successful status, exact expected amount, currency, customer and plan.
- [ ] Verify webhook authenticity using the configured Flutterwave webhook secret hash; process events idempotently and tolerate retries/out-of-order events.
- [ ] Do not grant Pro from a browser redirect, query parameter or client-supplied status.
- [ ] Implement cancellation, expiry, failed renewal, refunds, chargebacks, receipts and audit logs.
- [ ] Test in provider sandbox with card success/failure, M-Pesa success/failure, underpayment, wrong currency, replayed webhook and delayed webhook cases.
- [ ] Run a clean staging migration replay and RLS/advisor review before production schema changes.
- [ ] Keep payment secrets only in Supabase Edge Function secrets. Never use VITE_ prefixes for secrets.

## Kenya regulatory checkpoint

The Capital Markets (Licensing Requirements) (General) Regulations, 2025 define an investment adviser to include digital platforms providing automated, algorithm-driven investment advisory services with little or no human supervision. Ricom must obtain Kenyan legal/regulatory advice on whether its planned strategy signals, Spriggo AI recommendations and any future broker execution fall within a CMA-regulated activity before marketing those features as investment advice or enabling real-money execution. A subscription fee does not remove licensing obligations.

## Current state

The frontend shows USD pricing and planned Flutterwave/PayPal methods. No payment provider is connected, no checkout can be initiated, and no user can purchase Pro yet. The existing database billing foundation is KES-only. This is intentional: do not collect money until the schema and server-side payment lifecycle above are complete.
