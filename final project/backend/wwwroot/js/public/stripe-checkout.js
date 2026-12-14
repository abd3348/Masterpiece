(() => {
    'use strict';
    const section = document.getElementById('embedded-payment');
    if (!section) return;
    const status = document.getElementById('checkout-status');
    const methods = document.getElementById('payment-methods');
    const retry = document.getElementById('checkout-retry');
    const stripePanel = document.getElementById('stripe-checkout');
    const cliqPanel = document.getElementById('cliq-panel');
    const details = document.getElementById('cliq-details');
    const start = document.getElementById('cliq-start');
    const check = document.getElementById('cliq-check');
    const complete = document.getElementById('cliq-complete');
    const attempt = section.dataset.attempt;
    let checkout, timer, cliq, selected, busy = false, stopped = false, confirming = false;
    async function api(path, post = false) {
        const response = await fetch('/api/billing/' + path, {
            method: post ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
            headers: post ? { 'X-CSRF-TOKEN': section.dataset.csrf } : {}
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(data.detail || data.message || data.error || 'Payment could not load. Please try again.');
        return data;
    }
    function lock(value) {
        methods.disabled = value || !!cliq || confirming;
        start.disabled = check.disabled = complete.disabled = value;
    }
    function destroy() { checkout?.destroy(); checkout = null; }
    function showCliq(data) {
        selected = 'cliq'; cliq = data || null;
        methods.querySelector('[value="cliq"]').checked = true;
        destroy(); stripePanel.hidden = true; cliqPanel.hidden = false; retry.hidden = true;
        details.replaceChildren();
        if (cliq) {
            for (const [label, value] of [['Amount', `JOD ${cliq.amount}`], ['Request reference', cliq.messageId], ['Confirmation reference', cliq.confirmationId], ['Test payment', cliq.testPaymentConfirmed ? 'Paid' : cliq.providerStatus || cliq.state]]) {
                if (value == null) continue;
                const row = document.createElement('div'), term = document.createElement('dt'), description = document.createElement('dd');
                term.textContent = label; description.textContent = value;
                row.append(term, description); details.append(row);
            }
        }
        details.hidden = !cliq;
        start.hidden = !!cliq; check.hidden = !cliq?.messageId || cliq?.testPaymentConfirmed;
        complete.hidden = !cliq?.canCompleteTest;
        start.textContent = 'Pay test fee with CliQ';
        status.textContent = cliq && !cliq.messageId
            ? 'This CliQ request is pending or uncertain. Contact support before another payment attempt.'
            : cliq?.message || 'CliQ test payment uses the discounted amount in JOD.';
        if (cliq?.testPaymentConfirmed) { confirming = true; clearTimeout(timer); }
        lock(busy);
    }
    async function confirmation(count = 0) {
        if (stopped) return;
        confirming = true; lock(true); destroy();
        try {
            const data = await api('stripe/status/' + attempt);
            if (data.status === 'paid') { status.textContent = 'Payment confirmed. Your posting fee is recorded.'; return; }
            status.textContent = 'Payment submitted. Waiting for confirmation from Stripe…';
            if (count < 20) timer = setTimeout(() => confirmation(count + 1), 2000);
            else status.textContent = 'Confirmation is taking longer than expected. You can return to your account; your payment will be recorded when Stripe confirms it.';
        } catch (error) { status.textContent = error.message + ' Return to your account to check the latest payment status.'; }
    }
    async function loadStripe() {
        if (busy || stopped || confirming) return;
        busy = true; selected = 'stripe'; lock(true); retry.hidden = true;
        cliqPanel.hidden = true; stripePanel.hidden = false;
        status.textContent = 'Loading secure test card form…';
        try {
            if (typeof Stripe !== 'function') throw Error('The secure payment form could not load. Check your connection and allow js.stripe.com.');
            const data = await api('stripe/embedded/' + attempt, true);
            if (stopped) return;
            if (data.checkoutUrl) {
                const target = new URL(data.checkoutUrl, location.origin);
                if (target.origin !== location.origin || !target.pathname.startsWith('/billing/stripe/')) throw Error('Invalid payment address.');
                if (target.pathname.startsWith('/billing/stripe/checkout/')) target.searchParams.set('method', 'stripe');
                location.replace(target.href); return;
            }
            if (data.completed) { await confirmation(); return; }
            checkout = await Stripe(data.publishableKey).createEmbeddedCheckoutPage({
                fetchClientSecret: async () => data.clientSecret,
                onComplete: () => confirmation()
            });
            if (stopped) { destroy(); return; }
            checkout.mount('#stripe-checkout');
            status.textContent = 'Stripe test card payment. The JOD posting fee is converted to the USD amount shown above.';
        } catch (error) { destroy(); status.textContent = error.message; retry.hidden = false; }
        finally { busy = false; lock(false); }
    }
    async function initialize() {
        if (busy || stopped) return;
        let resumeStripe = false;
        busy = true; lock(true); retry.hidden = true;
        try {
            const data = await api('methods/' + attempt);
            if (stopped) return;
            if (data.feeStatus === 'paid') {
                confirming = true;
                if (data.cliq?.testPaymentConfirmed) showCliq(data.cliq);
                else status.textContent = 'Your posting fee is already paid.';
            }
            else if (data.cliq) showCliq(data.cliq);
            else {
                status.textContent = 'Choose Stripe or CliQ to continue in test mode.';
                resumeStripe = new URL(location.href).searchParams.get('method') === 'stripe';
                if (resumeStripe) methods.querySelector('[value="stripe"]').checked = true;
            }
        } catch (error) { status.textContent = error.message; retry.hidden = false; }
        finally { busy = false; lock(false); }
        if (resumeStripe) await loadStripe();
    }
    async function cliqAction(action) {
        if (busy || stopped || confirming) return;
        busy = true; lock(true); status.textContent = action === 'status' ? 'Checking CliQ Sandbox…' : 'Processing CliQ test payment…';
        try {
            const path = action === 'start' ? 'cliq/start/' + attempt : 'cliq/' + action + '/' + cliq.attemptId;
            const data = await api(path, true);
            if (stopped) return;
            if (data.stripePending) { cliq = null; cliqPanel.hidden = true; await confirmation(); }
            else showCliq(data);
        } catch (error) {
            const message = error.message;
            try { const data = await api('methods/' + attempt); if (data.cliq) showCliq(data.cliq); else cliq = null; } catch { /* Preserve the saved pending request on network failure. */ }
            status.textContent = message;
        } finally { busy = false; lock(false); }
    }
    methods.addEventListener('change', event => {
        if (event.target.value === 'stripe') loadStripe(); else showCliq(null);
    });
    start.addEventListener('click', () => cliqAction('start'));
    check.addEventListener('click', () => cliqAction('status'));
    complete.addEventListener('click', () => cliqAction('complete-test'));
    retry.addEventListener('click', () => selected === 'stripe' ? loadStripe() : initialize());
    window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); destroy(); }, { once: true });
    initialize();
})();
