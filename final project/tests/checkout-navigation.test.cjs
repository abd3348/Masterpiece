const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('property and partial checkout allow only same-origin loopback HTTP billing pages', () => {
    let checks = 0;
    for (const file of ['landlord/shared.js', 'tenant/sublets.js']) {
        const source = fs.readFileSync('backend/wwwroot/js/' + file, 'utf8');
        for (const [, expression] of source.matchAll(/const localTest = (.+);/g)) {
            checks++;
            const allowed = (url, origin = 'http://localhost:5080') => vm.runInNewContext(expression, {
                target: new URL(url), window: { parent: { location: { origin } } }
            });
            assert.equal(allowed('http://localhost:5080/billing/stripe/checkout/attempt123'), true);
            assert.equal(allowed('http://localhost:5080/billing/stripe/return?attempt=123&outcome=success'), true);
            assert.equal(allowed('http://localhost:5080/billing/development/fee123'), true);
            assert.equal(allowed('http://127.0.0.1:5080/billing/stripe/checkout/a', 'http://127.0.0.1:5080'), true);
            for (const url of [
                'http://example.com/billing/stripe/checkout/a',
                'http://localhost:9999/billing/stripe/checkout/a',
                'http://localhost:5080/admin',
                'http://localhost:5080/billing/stripe/checkout/a/extra',
                'ftp://localhost:5080/billing/stripe/checkout/a'
            ]) assert.equal(allowed(url), false, url);
        }
    }
    assert.equal(checks, 3, 'all three payment entry points are covered');
});
