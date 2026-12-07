process.env.NODE_ENV = 'production';
const assert = require('node:assert/strict');
const express = require('express');
const guard = require('../src/middleware/csrfProtection');

(async () => {
    const app = express();
    let mutations = 0;
    app.use('/api', guard, express.json());
    app.all('/api', (req, res) => {
        if (req.method !== 'GET') mutations++;
        res.json({ success: true });
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api`;
    try {
        for (const headers of [
            { Origin: 'https://attacker.invalid' },
            { Origin: 'https://attacker.invalid', Authorization: 'Bearer fake' },
            { Origin: 'null' },
            { Origin: 'https://mgood.my.id.attacker.invalid' },
            { Origin: 'https://attacker.invalid', Referer: 'https://mgood.my.id/orders' },
            { Referer: 'https://mgood.my.id.attacker.invalid/orders' },
            { Referer: 'malformed' },
            { Cookie: 'mgo_api_token=fake' },
            { Cookie: 'mgo_api_token=fake', 'Sec-Fetch-Site': 'same-site' },
            { 'Sec-Fetch-Site': 'cross-site' },
            { Cookie: 'mgo_api_token=fake', 'X-Client-Type': 'desktop-app' },
        ]) {
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: '{invalid-json',
            });
            assert.equal(response.status, 403);
            assert.equal((await response.json()).data.code, 'CSRF_ORIGIN_DENIED');
        }
        assert.equal(mutations, 0, 'Ditolak sebelum parser/controller berjalan');
        for (const headers of [
            { Origin: 'http://localhost:5173', Cookie: 'test=1' },
            { Origin: 'http://tauri.localhost', Cookie: 'test=1' },
            { Origin: 'https://tauri.localhost', Cookie: 'test=1' },
            { Origin: 'tauri://localhost', Cookie: 'test=1' },
            { Referer: 'https://mgood.my.id/orders', Cookie: 'test=1' },
            { Authorization: 'Bearer native-token', Cookie: 'test=1' },
            {},
        ]) {
            assert.equal((await fetch(url, { method: 'POST', headers, body: 'x=1' })).status, 200);
        }
        const before = mutations;
        for (const method of ['PUT', 'PATCH', 'DELETE'])
            assert.equal(
                (await fetch(url, { method, headers: { Origin: 'https://attacker.invalid' } }))
                    .status,
                403
            );
        assert.equal(mutations, before);
        assert.equal(
            (await fetch(url, { headers: { Origin: 'https://attacker.invalid' } })).status,
            200
        );
        console.log(
            'PASS: CSRF menolak Origin palsu/null, cookie tanpa asal, Referer palsu, metadata browser dan penyamaran desktop; Origin Tauri/dev, Referer valid dan Bearer native tetap berjalan.'
        );
    } finally {
        server.close();
        server.closeAllConnections();
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
