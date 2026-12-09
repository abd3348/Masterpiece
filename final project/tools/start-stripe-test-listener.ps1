param([string]$ForwardTo = 'http://localhost:5080/api/billing/stripe/webhook')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$stripeExecutable = Join-Path $projectRoot 'tmp\stripe-cli\stripe.exe'
$secretFile = Join-Path $env:APPDATA 'Microsoft\UserSecrets\CampusMate-Stripe-Local\secrets.json'
if (!(Test-Path -LiteralPath $stripeExecutable)) { throw 'Stripe CLI is missing from tmp/stripe-cli.' }
$settings = Get-Content -LiteralPath $secretFile -Raw | ConvertFrom-Json
if (!$settings.'Stripe:SecretKey'.StartsWith('sk_test_')) { throw 'A Stripe test key is required.' }
$env:STRIPE_API_KEY = $settings.'Stripe:SecretKey'
& $stripeExecutable listen --latest --skip-update --forward-to $ForwardTo --events 'checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired' 2>&1 |
    ForEach-Object { $_.ToString() -replace 'whsec_[A-Za-z0-9]+', '[signing secret hidden]' }
