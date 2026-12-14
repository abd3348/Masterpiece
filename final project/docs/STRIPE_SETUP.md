# Stripe posting fees

The Stripe provider handles property and partial-rental publishing fees. All existing fee ownership checks and campaign discounts apply. A checkout attempt snapshots the JOD price, configured conversion rate, charge currency, charge amount and owner before the Stripe request.

## Server configuration

Payments now use Embedded Checkout inside `/billing/stripe/checkout/{attemptId}`. Stripe.js loads from `https://js.stripe.com/endive/stripe.js`, mounts its secure card form on the site and uses `ui_mode=embedded_page` with `redirect_on_completion=never`. The form's completion callback waits for the existing webhook-confirmed payment state. It never marks a fee paid itself.

Configure `Stripe:PublishableKey` alongside the secret key using User Secrets. Both keys must belong to the same Stripe account and mode. The owner-only, CSRF-protected embedded endpoint retrieves the session's client secret directly from Stripe; it is not persisted in the database or included in URLs. Old open hosted sessions are expired before creating a replacement embedded checkout. Completed sessions are reconciled instead of charged again.

The default provider is Stripe in Test mode. No secret is committed. Configure secrets locally with:

```powershell
dotnet user-secrets set "Stripe:SecretKey" "YOUR_STRIPE_TEST_SECRET_KEY" --project backend/CampusMate.csproj
dotnet user-secrets set "Stripe:WebhookSecret" "YOUR_WEBHOOK_SIGNING_SECRET" --project backend/CampusMate.csproj
```

This project currently rejects live checkout: both available payment methods are test-only. See PAYMENT_METHODS.md for the CliQ Sandbox capability and its settlement limitation.

Charge currency and conversion must be explicitly approved and configured. The default charge currency is USD, with Stripe:JodToChargeRate=0 to prevent accidental currency relabelling or an assumed conversion. Set the number of charge-currency units per JOD using Stripe__JodToChargeRate or user-secrets. Supported configured currencies are USD, EUR, GBP and AED. The implementation rounds to the charge currency's cents and records that exact amount. JOD remains the platform's fee currency. Currency support depends on the Stripe merchant account.

Set Campus:PublicOrigin to the site origin, for example http://localhost:5080 locally or the public HTTPS origin after deployment.

## Webhook

The endpoint is POST /api/billing/stripe/webhook. It verifies the Stripe signature on the original request body, the SDK's API version, test/live mode, session ID, fee reference, owner, currency and amount. This is the only endpoint exempted from CSRF validation for Stripe.

Subscribe to:

- checkout.session.completed
- checkout.session.async_payment_succeeded
- checkout.session.async_payment_failed
- checkout.session.expired

Configure the webhook API version to 2026-11-18.endive, pinned by Stripe.net 53.2.0. The isolated test runner also prints this version.

Use the Stripe CLI to forward events during local testing:

```powershell
stripe login
stripe listen --forward-to localhost:5080/api/billing/stripe/webhook
```

Save the whsec_ signing secret printed by that listener as Stripe:WebhookSecret, then restart Campus Mate. Use Stripe's test cards in the embedded checkout form. No card details pass through Campus Mate.

## Payment state

An authenticated payment page shows the original JOD posting fee, campaign discount, final JOD price and a choice between Stripe and CliQ. The Stripe choice shows the exact USD charge and opens an embedded form without leaving the site. The charge is calculated after the discount. The approved local test configuration uses 1.41043724 USD per JOD: JOD 20 becomes USD 28.21, JOD 5 becomes USD 7.05, and a 50% discount on JOD 20 becomes USD 14.10. This is a configured test rate, not a live exchange-rate feed.

The local CLI installed under `tmp/stripe-cli` can be restarted with `./tools/start-stripe-test-listener.ps1`. It reads the test key from User Secrets and hides the signing secret from its logs. Keep this listener running while making local test-card payments. Restart the app after changing User Secrets.

A return URL displays the saved payment status and polls briefly for webhook processing. Opening the success URL never marks a fee paid. Each owner can read only the status of their own fee.

Repeated clicks reuse the pending session. A network timeout is retried with the same Stripe idempotency key and unchanged parameters. An unresolved attempt older than 23 hours requires reconciliation before another payment is allowed. Inspect the attempt, Stripe Dashboard and webhook deliveries to resolve an uncertain payment.

Signed events are deduplicated in PaymentEvents. An old expiration/failure event cannot undo a paid fee. Test charges are recorded with Provider=stripe and Simulated=true.

The webhook records payment even when an owner deleted the advertisement during Checkout. Owner-deleted or administrator-suspended advertisements stay hidden. Partial offers whose rental ended or whose dates now conflict remain unpublished and generate a support notification. Listing deletion never initiates a refund.

The old simulated checkout is available only when Payments:Provider=Development and ASPNETCORE_ENVIRONMENT=Development. It is disabled when Stripe is selected.

## Verification

The test console creates and deletes a new SQL database whose name must start with CampusMateStripeTest_. It uses an in-memory Stripe HTTP stub, so its checks do not call Stripe or collect money.

```powershell
$env:CAMPUS_STRIPE_TEST_CONNECTION = 'Server=.;Database=CampusMateStripeTest_UNIQUE_NAME;Integrated Security=True;Encrypt=True;TrustServerCertificate=True'
dotnet run --project tests/StripeBillingChecks/StripeBillingChecks.csproj -c Release
```

An actual Stripe test-card payment requires account keys and a running webhook listener. This is separate from stub-based verification.
