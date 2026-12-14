# Two test payment methods

The posting-fee page at `/billing/stripe/checkout/{attemptId}` offers Stripe and CliQ on the same page. Opening the page saves a price quote but creates no provider payment. Stripe opens its embedded card form on this page. CliQ's Pay test fee button initiates and confirms a Sandbox test payment on the server.

Both methods are test-only. Stripe converts the discounted JOD fee to the configured USD equivalent. CliQ uses the discounted JOD amount directly. All prices, ownership and payment references come from server records.

## CliQ test completion

The development gateway is pinned to `https://jpcjofsdev.apigw-az-eu.webmethods.io`, uses PIS v0.4.3 initiation, status and instruction/confirmation endpoints, and refuses redirects. JoPacc:Environment must be Sandbox, JoPacc:SimulateSuccessfulPayment must be true, ASPNETCORE_ENVIRONMENT must be Development, and Stripe must remain in Test mode. No bank details or live credentials are used.

An Accepted initiation is saved with its messageId and instructionId and remains unpaid. The server submits that saved instruction and exact JOD amount to `/PIS/instruction/confirmation`. An Accepted confirmation with a confirmationId and matching amount, currency, transaction count and payment method completes the local test payment. The Sandbox can accept fictitious references, so this is explicitly a simulation and never proof of real settlement.

Successful test confirmation is recorded atomically as ListingFees.Status=paid, PaidAt, Provider=cliq-sandbox, ProviderPaymentId=confirmationId, Amount=the snapshotted JOD price, and Simulated=true. The attempt stores ConfirmationId, State=paid and IsOpen=false. PaymentEvents deduplicates the confirmation, and the activity log identifies it as a CliQ Sandbox payment. `settlementVerified` remains false; `testPaymentConfirmed` is true only after the local paid transaction commits.

The same publication helper as Stripe applies: approved properties publish; properties needing review stay pending; suspended or owner-deleted properties stay hidden. Eligible partial offers publish. If the rental ended, dates expired or another offer conflicts during payment, the fee remains recorded and a support notification explains why publication was withheld. Deletion never triggers a refund.

Existing accepted requests can be completed using Complete test payment. Check status only reads their saved provider request and never marks payment paid. Reopening or repeating a completed confirmation returns the saved result without another provider request or payment event.

## Duplicate and failure handling

A Sandbox check verified that repeated initiation POSTs with the same x-idempotency-key return DIFFERENT messageIds. The application therefore reserves each initiation and confirmation before sending it and never automatically resubmits an uncertain result. A timeout or malformed/wrong-amount response keeps the fee unpaid and blocks another payment until support reconciliation. Definitively rejected confirmations leave the saved request available for an explicit confirmation retry.

CliQ reserves the fee and expires existing payable Stripe sessions before initiating. A completing Stripe session prevents CliQ initiation, and an open CliQ attempt blocks Stripe. Ownership, CSRF, restricted-account checks and SQL transaction locking apply server-side across tabs.

## Local verification

Apply the additive JoPaccSandboxPayments and CliqSandboxConfirmation migrations. The latter only adds a nullable ConfirmationId and unique filtered index; it does not mark existing requests paid.

`tests/StripeBillingChecks` creates a new, uniquely named CampusMateStripeTest_ SQL database, runs tests and deletes only the database it created. Its HTTP stubs cover authorization, discounts, successful property/partial payments, admin review, deleted listings, uncertain confirmations, wrong amounts and duplicate protection. Set CAMPUS_CLIQ_SANDBOX_SMOKE=1 to additionally run real JoPACC Sandbox initiation/confirmation against that isolated test database. No real money is transferred. Stripe test-card completion still requires the configured local Stripe CLI webhook listener.
