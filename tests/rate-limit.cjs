process.env.NODE_ENV = 'test';
const assert = require('node:assert/strict');
const express = require('express');

process.env.RATE_LIMIT_WINDOW_MINUTES = '15';
process.env.RATE_LIMIT_MAX_REQUESTS = '2';
const limiter = require('../src/middleware/rateLimit');
const handler = require('../src/middleware/errorHandler');

(async () => {
    const app = express();
    app.use('/api', limiter);
    app.get('/api/test', (req, res) => res.json({ success: true }));
    app.use(handler);

    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    try {
        let checks = 0;
        for (let index = 0; index < 2; index++) {
            const response = await fetch(base + '/api/test');
            assert.equal(response.status, 200);
            assert.equal((await response.json()).success, true);
            checks++;
        }

        const limited = await fetch(base + '/api/test');
        assert.equal(limited.status, 429);
        const body = await limited.json();
        assert.equal(body.success, false);
        assert.match(body.message, /Terlalu banyak permintaan/);
        assert(limited.headers.get('ratelimit'));
        assert(limited.headers.get('retry-after'));
        checks++;

        const separateSession = await fetch(base + '/api/test', {
            headers: { Authorization: 'Bearer separate-cashier-session' },
        });
        assert.equal(separateSession.status, 200);
        checks++;

        console.log(`PASS: ${checks} skenario global API rate limit.`);
    } finally {
        server.close();
        server.closeAllConnections();
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
