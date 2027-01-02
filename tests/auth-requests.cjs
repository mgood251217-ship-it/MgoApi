process.env.NODE_ENV = 'production';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');

(async () => {
    process.env.AUTH_STATE_PATH = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-auth-limits-'));
    const env = require('../src/config/env');
    const limiter = require('../src/utils/loginRateLimiter');
    const app = express();
    let calls = 0;
    app.use('/api', require('../src/middleware/authRequestBody'));
    app.use(express.json());
    app.post(['/api/auth/login', '/api/auth/desktop-login'], (req, res) => {
        calls++;
        res.json({ success: true, body: req.body, limited: req.authIpRateLimited });
    });
    app.post('/api/orders/1', (req, res) => res.status(200).json({ success: true }));
    app.use(require('../src/middleware/errorHandler'));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(action, body, headers = {}) {
        const endpoint =
            action === 'desktop_login'
                ? '/api/auth/desktop-login'
                : action === 'update_order'
                  ? '/api/orders/1'
                  : '/api/auth/login';
        return fetch(base + endpoint, { method: 'POST', headers, body });
    }
    try {
        for (const action of ['login', 'desktop_login']) {
            const fields =
                action === 'login'
                    ? {
                          username: 'audit',
                          password: 'test',
                          'g-recaptcha-response': 'x'.repeat(3000),
                      }
                    : { ticket: 'a'.repeat(64) };
            const multipart = new FormData();
            for (const [key, value] of Object.entries(fields)) multipart.set(key, value);
            for (const [body, headers] of [
                [multipart, {}],
                [JSON.stringify(fields), { 'Content-Type': 'application/json' }],
                [new URLSearchParams(fields), {}],
            ]) {
                const response = await request(action, body, headers);
                assert.equal(response.status, 200);
                const data = await response.json();
                assert.deepEqual(data.body, fields);
                assert.equal(data.limited, true);
            }
        }
        const maximum = new FormData();
        for (let i = 0; i < 8; i++) maximum.append('field' + i, 'value');
        assert.equal((await request('login', maximum)).status, 200);
        const cases = [];
        const many = new FormData();
        for (let i = 0; i < 9; i++) many.append('field' + i, 'value');
        cases.push([many, {}, 413]);
        const large = new FormData();
        large.append('password', 'x'.repeat(8193));
        cases.push([large, {}, 413]);
        const file = new FormData();
        file.append('picture', new Blob(['test']), 'test.png');
        cases.push([file, {}, 400]);
        const duplicate = new FormData();
        duplicate.append('password', 'a');
        duplicate.append('password', 'b');
        cases.push([duplicate, {}, 400]);
        cases.push([
            JSON.stringify({ password: 'x'.repeat(8193) }),
            { 'Content-Type': 'application/json' },
            413,
        ]);
        cases.push([
            JSON.stringify({ password: 'x'.repeat(70000) }),
            { 'Content-Type': 'application/json' },
            413,
        ]);
        cases.push([
            JSON.stringify({ password: { toString: null } }),
            { 'Content-Type': 'application/json' },
            400,
        ]);
        cases.push(['{invalid', { 'Content-Type': 'application/json' }, 400]);
        cases.push([
            new URLSearchParams(
                Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['f' + i, 'x']))
            ),
            {},
            413,
        ]);
        cases.push(['plain text', { 'Content-Type': 'text/plain' }, 415]);
        const before = calls;
        for (const [body, headers, status] of cases) {
            const response = await request('login', body, headers);
            assert.equal(response.status, status);
            assert.equal((await response.json()).success, false);
        }
        assert.equal(calls, before, 'Request ditolak sebelum controller berjalan');
        // Tanpa Content-Length pun multipart tetap dibatasi per field/part.
        const chunked = await new Promise((resolve, reject) => {
            const req = http.request(
                base + '/api/auth/login',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'multipart/form-data; boundary=audit' },
                },
                (res) => {
                    let body = '';
                    res.on('data', (chunk) => {
                        body += chunk;
                    });
                    res.on('end', () => resolve({ status: res.statusCode, body }));
                }
            );
            req.on('error', reject);
            req.write('--audit\r\nContent-Disposition: form-data; name="password"\r\n\r\n');
            req.write('x'.repeat(10000));
            req.end('\r\n--audit--\r\n');
        });
        assert.equal(chunked.status, 413);
        assert.equal(calls, before);
        const filePath = path.join(env.authStatePath, 'login-rate.json');
        const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
        const ip = Object.keys(state).find((key) => key.startsWith('ip:'));
        assert(ip);
        state[ip].count = 100;
        await fs.writeFile(filePath, JSON.stringify(state));
        const limited = await request('login', '{invalid', { 'Content-Type': 'application/json' });
        assert.equal(limited.status, 429);
        assert(Number(limited.headers.get('retry-after')) > 0);
        assert.equal(calls, before, 'IP dibatasi sebelum parser JSON');
        // Endpoint lain tidak ikut memakai batas login.
        assert.equal(
            (
                await request('update_order', JSON.stringify({ note: 'x'.repeat(10000) }), {
                    'Content-Type': 'application/json',
                })
            ).status,
            200
        );
        const now = Math.floor(Date.now() / 1000);
        assert(limiter.consumeIp('127.0.0.1', now + 301) === 0);
        const LoginRequest = require('../src/requests/LoginRequest');
        const DesktopLoginRequest = require('../src/requests/DesktopLoginRequest');
        const web = {
            body: { username: ' ADMIN ', password: ' secret ' },
            hostname: 'web.example.test',
            ip: '192.0.2.1',
            get: () => undefined,
        };
        assert.deepEqual(LoginRequest.input(web), {
            username: 'admin',
            password: ' secret ',
            client: undefined,
            app: false,
        });
        await LoginRequest.validate({ ...web, get: () => 'desktop-app' });
        await LoginRequest.validate({ ...web, get: () => 'mobile-app' });
        await assert.rejects(LoginRequest.validate(web), {
            message: 'reCAPTCHA tidak valid!',
            status: 200,
        });
        web.body['g-recaptcha-response'] = 'test-token';
        const originalFetch = global.fetch;
        try {
            global.fetch = async () => ({
                json: async () => ({ success: true, score: 0.9, action: 'login' }),
            });
            await LoginRequest.validate(web);
            global.fetch = async () => ({
                json: async () => ({ success: true, score: 0.1, action: 'login' }),
            });
            await assert.rejects(LoginRequest.validate(web), {
                message: 'Aktivitas mencurigakan terdeteksi!',
                status: 200,
            });
            global.fetch = async () => {
                throw Error('Network test');
            };
            await assert.rejects(LoginRequest.validate(web), {
                message: 'Gagal memverifikasi reCAPTCHA. Coba lagi.',
                status: 200,
            });
        } finally {
            global.fetch = originalFetch;
        }
        const ticket = 'a'.repeat(64);
        assert.equal(DesktopLoginRequest.validate({ body: { ticket } }), ticket);
        for (const ticket of [undefined, [], 'invalid'])
            assert.throws(() => DesktopLoginRequest.validate({ body: { ticket } }), {
                message: 'Tautan MGO tidak valid. Klik Kelola kembali dari Center.',
                business: true,
            });
        console.log(
            'PASS: batas parsing login/handoff, IP sebelum parser, endpoint lain; Request normalisasi, reCAPTCHA web/native dan validasi tiket.'
        );
    } finally {
        server.close();
        server.closeAllConnections();
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
