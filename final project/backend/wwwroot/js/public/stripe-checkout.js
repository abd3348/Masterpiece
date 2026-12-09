(() => {
    'use strict';
    const section = document.getElementById('embedded-payment');
    if (!section) return;
    const status = document.getElementById('checkout-status');
    const retry = document.getElementById('checkout-retry');
    const attempt = section.dataset.attempt;
    let checkout, timer, busy = false, stopped = false;
    async function responseJson(response) {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(data.detail || data.message || data.error || 'Payment could not load. Please try again.');
        return data;
    }
    async function confirmation(count = 0) {
        if (stopped) return;
        try {
            const data = await responseJson(await fetch('/api/billing/stripe/status/' + attempt,
                { credentials: 'same-origin', cache: 'no-store' }));
            if (data.status === 'paid') {
                status.textContent = 'Payment confirmed. Your posting fee is recorded.';
                return;
            }
            status.textContent = 'Payment submitted. Waiting for confirmation from Stripe…';
            if (count < 20) timer = setTimeout(() => confirmation(count + 1), 2000);
            else status.textContent = 'Confirmation is taking longer than expected. You can return to your account; your payment will be recorded when Stripe confirms it.';
        } catch (error) { status.textContent = error.message + ' Return to your account to check the latest payment status.'; }
    }
    async function initialize() {
        if (busy || stopped) return;
        busy = true;
        retry.hidden = true;
        status.textContent = 'Loading secure payment form…';
        try {
            if (typeof Stripe !== 'function') throw Error('The secure payment form could not load. Check your connection and allow js.stripe.com.');
            const data = await responseJson(await fetch('/api/billing/stripe/embedded/' + attempt, {
                method: 'POST', credentials: 'same-origin', cache: 'no-store',
                headers: { 'X-CSRF-TOKEN': section.dataset.csrf }
            }));
            if (stopped) return;
            if (data.checkoutUrl) {
                const target = new URL(data.checkoutUrl, location.origin);
                if (target.origin !== location.origin || !target.pathname.startsWith('/billing/stripe/'))
                    throw Error('Invalid payment address.');
                location.replace(target.href);
                return;
            }
            if (data.completed) { await confirmation(); return; }
            const stripe = Stripe(data.publishableKey);
            checkout = await stripe.createEmbeddedCheckoutPage({
                fetchClientSecret: async () => data.clientSecret,
                onComplete: () => {
                    checkout?.destroy();
                    checkout = null;
                    confirmation();
                }
            });
            if (stopped) { checkout.destroy(); return; }
            checkout.mount('#stripe-checkout');
            status.textContent = 'Enter your card details below. Your card is processed securely by Stripe.';
        } catch (error) {
            checkout?.destroy();
            checkout = null;
            status.textContent = error.message;
            retry.hidden = false;
        } finally { busy = false; }
    }
    retry.addEventListener('click', initialize);
    window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); checkout?.destroy(); }, { once: true });
    initialize();
})();
