const assert = require('node:assert/strict');
const { Client } = require('./helpers/backend-client.cjs');

async function main() {
    const guest = new Client();
    const other = new Client();
    const tenant = new Client();
    const landlord = new Client();
    const admin = new Client();
    await guest.bootstrap();
    await other.bootstrap();
    await tenant.login('tenant@campus.test');
    await landlord.login('owner@campus.test');
    await admin.login('admin@campus.test');
    for (const client of [landlord, admin])
        assert.equal((await client.request('GET', '/api/me/face')).available, true);
    const status = await tenant.request('GET', '/api/me/face');
    assert.equal(status.available, true, 'Run this check against a configured Development server');
    assert.deepEqual(Object.keys(status).sort(), ['available', 'enrolled', 'enrolledAt']);
    await guest.request('GET', '/api/me/face', undefined, 401);
    await guest.request('POST', '/api/me/face/challenge', { password: 'anything', consent: true }, 401);
    await tenant.request('POST', '/api/me/face/challenge', { password: 'incorrect', consent: true }, 401);
    await tenant.request('POST', '/api/me/face/challenge', { password: 'Campus123', consent: false }, 400);
    const email = 'face-test-' + Date.now() + '@campus.test';
    const challenge = await guest.request('POST', '/api/auth/face/challenge', { email });
    assert.deepEqual(Object.keys(challenge).sort(), ['expiresAt', 'sessionId', 'stage']);
    assert.equal(challenge.stage, 'center');
    await guest.request('POST', '/api/auth/face/' + challenge.sessionId + '/complete', undefined, 400);
    await other.request('POST', '/api/auth/face/' + challenge.sessionId + '/complete', undefined, 400);
    await guest.request('POST', '/api/me/face/' + challenge.sessionId + '/complete', undefined, 400);
    await guest.request('POST', '/api/face/' + challenge.sessionId + '/frame', { image: 'invalid' }, 400);
    await new Promise(resolve => setTimeout(resolve, 500));
    const framePath = '/api/face/' + challenge.sessionId + '/frame';
    await guest.request('POST', framePath, { image: 'x'.repeat(200) }, 400, { noCsrf: true });
    const processed = await guest.request('POST', framePath, { image: Buffer.alloc(200).toString('base64') });
    assert.equal(processed.complete, false);
    assert.equal(processed.stage, 'center');
    assert.equal(typeof processed.message, 'string');
    await guest.request('POST', '/api/auth/face/' + challenge.sessionId + '/complete', undefined, 400);
    for (let index = 0; index < 4; index++)
        await guest.request('POST', '/api/auth/face/challenge', { email });
    await guest.request('POST', '/api/auth/face/challenge', { email }, 429);
    const snapshot = await tenant.bootstrap();
    assert.equal(snapshot.currentUser.id, (await tenant.bootstrap()).currentUser.id);
    assert.equal(JSON.stringify(snapshot).includes('protectedTemplate'), false);
    console.log('Face credential access, password/consent, cookie binding, incomplete challenge, frame validation and rate limits passed.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
