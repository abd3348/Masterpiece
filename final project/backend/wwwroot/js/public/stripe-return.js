(() => {
    'use strict';
    const params = new URLSearchParams(location.search);
    const attempt = params.get('attempt');
    const title = document.getElementById('payment-title');
    const description = document.getElementById('payment-description');
    const refresh = document.getElementById('payment-refresh');
    const cancelled = params.get('outcome') === 'cancel';
    let timer;
    let checks = 0;
    let busy = false;
    async function check() {
        if (busy) return;
        busy = true;
        clearTimeout(timer);
        refresh.hidden = true;
        try {
            if (!/^[a-f0-9]{32}$/.test(attempt || '')) throw Error('This payment reference is invalid.');
            const response = await fetch('/api/billing/stripe/status/' + attempt, { credentials: 'same-origin', cache: 'no-store' });
            if (response.status === 401) throw Error('Sign in to view the payment status for your account.');
            if (!response.ok) throw Error('Payment status is temporarily unavailable. Try again.');
            const data = await response.json();
            document.getElementById('payment-amount').textContent = data.amount + ' ' + data.currency + ' · posting fee ' + data.jodAmount + ' JOD';
            document.getElementById('payment-mode').textContent = data.testMode ? 'Stripe test mode · no real money collected' : '';
            document.getElementById('payment-return').href = '/#' + encodeURIComponent(data.route);
            if (data.status === 'paid') {
                title.textContent = 'Payment confirmed';
                description.textContent = 'Your publishing fee is recorded. Publication follows the advertisement’s review and availability status.';
            } else if (data.status === 'expired') {
                title.textContent = 'Checkout expired';
                description.textContent = 'Return to your listing to start a new checkout.';
            } else {
                title.textContent = cancelled ? 'Checkout cancelled' : 'Waiting for confirmation';
                description.textContent = cancelled
                    ? 'Checkout was closed. A payment already completed will still be recorded when Stripe confirms it.'
                    : 'Stripe confirmation is still pending. You can return to your account while we wait.';
                if (!cancelled && ++checks < 15) timer = setTimeout(check, 2000);
                else refresh.hidden = false;
            }
        } catch (error) {
            title.textContent = 'Payment status';
            description.textContent = error.message;
            refresh.hidden = false;
        } finally { busy = false; }
    }
    refresh.addEventListener('click', () => { checks = 0; check(); });
    window.addEventListener('pagehide', () => clearTimeout(timer), { once: true });
    check();
})();
