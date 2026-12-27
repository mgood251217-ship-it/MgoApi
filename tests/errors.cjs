process.env.NODE_ENV = 'production';
const assert = require('node:assert/strict');
const express = require('express');
const util = require('node:util');
const secret = 'ER_PRIVATE_SQL SELECT password FROM audit_private C:/private/server/file';
const failure = () => Object.assign(new Error(secret), { code: 'ER_PRIVATE_SQL', sql: secret });
const dbPath = require.resolve('../src/config/db');
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
        query: async () => {
            throw failure();
        },
        getConnection: async () => {
            throw failure();
        },
    },
};
const handler = require('../src/middleware/errorHandler');
const asyncHandler = require('../src/middleware/asyncHandler');
const BusinessError = require('../src/utils/BusinessError');
const order = require('../src/controllers/OrderController');
const finance = require('../src/controllers/FinanceController');
const users = require('../src/models/User');
users.getProductionSettings = async () => ({ picture: '', production_sections: null });
users.hasProductionSections = async () => false;
require('../src/utils/imageHelpers').compressImage = async () => {
    throw failure();
};
const user = require('../src/controllers/UserController');

(async () => {
    const log = [],
        original = console.error;
    console.error = (...values) => log.push(util.format(...values));
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.user = { user_id: 1, store_id: 8, role: 'ADMIN' };
        next();
    });
    app.post('/order', asyncHandler(order.update));
    app.post('/preview', asyncHandler(order.fullPrice));
    app.post(
        '/upload',
        (req, res, next) => {
            req.file = {};
            next();
        },
        asyncHandler(user.update)
    );
    app.post('/raw', (req, res, next) => next(failure()));
    app.post('/business', (req, res, next) => next(new BusinessError('Stok tidak cukup.')));
    app.post('/status', (req, res, next) => next(Object.assign(failure(), { status: 400 })));
    app.post('/invalid-status', (req, res, next) =>
        next(Object.assign(failure(), { statusCode: 999 }))
    );
    app.post('/multipart', require('multer')({ limits: { fields: 1 } }).none());
    app.use(handler);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let checks = 0;
    try {
        for (const [route, body, status] of [
            ['/order', { order_id: 1 }, 500],
            ['/preview', { order_id: 1, product_id: 1 }, 200],
            [
                '/upload',
                { id: '1', name: 'Audit', username: 'audit', initial: 'A', role: 'ADMIN' },
                200,
            ],
            ['/raw', {}, 500],
            ['/status', {}, 400],
            ['/invalid-status', {}, 500],
        ]) {
            const response = await fetch(base + route, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            assert.equal(response.status, status, route);
            const text = await response.text();
            assert(
                !/ER_PRIVATE|audit_private|SELECT password|private.server|Debug|stack/.test(text),
                route
            );
            assert.equal(JSON.parse(text).success, false);
            checks++;
        }
        for (const [body, status, message] of [
            ['{invalid', 400, 'Format JSON tidak valid.'],
            [
                JSON.stringify({ text: 'x'.repeat(120000) }),
                413,
                'Ukuran data permintaan terlalu besar.',
            ],
        ]) {
            const response = await fetch(base + '/raw', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
            });
            assert.equal(response.status, status);
            assert.equal((await response.json()).message, message);
            checks++;
        }
        const business = await fetch(base + '/business', { method: 'POST' });
        assert.equal(business.status, 400);
        assert.equal((await business.json()).message, 'Stok tidak cukup.');
        const form = new FormData();
        form.set('one', '1');
        form.set('two', '2');
        const upload = await fetch(base + '/multipart', { method: 'POST', body: form });
        assert.equal(upload.status, 400);
        assert.equal((await upload.json()).message, 'Data unggahan tidak valid.');
        assert(!JSON.stringify(await finance.refreshFinance(8, '2026-12-07')).includes(secret));
        const sent = failure();
        let forwarded;
        handler(sent, {}, { headersSent: true }, (error) => {
            forwarded = error;
        });
        assert.equal(forwarded, sent);
        assert(
            log.some((line) => line.includes(secret)),
            'Detail error hanya tersimpan di log server'
        );
        console.log(
            `PASS: ${checks + 4} skenario error internal/SQL/path, preview order, upload, Finance, JSON/ukuran/multipart, status HTTP, validasi bisnis dan log server.`
        );
    } finally {
        console.error = original;
        server.close();
        server.closeAllConnections();
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
