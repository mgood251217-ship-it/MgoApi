// Semua perubahan hanya pada MariaDB sementara, bukan koneksi .env developer.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const net = require('node:net');
const http = require('node:http');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const mysql = require('mysql2/promise');
const repo = path.resolve(__dirname, '..'),
    fixtures = path.join(__dirname, 'fixtures');
const bin = process.env.MGO_TEST_MYSQL_BIN || 'C:/xampp/mysql/bin';
const php = process.env.MGO_TEST_PHP || 'C:/xampp/php/php.exe';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let daemon, phpServer, admin, pool, server;
async function freePort() {
    const socket = net.createServer();
    await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
    const port = socket.address().port;
    await new Promise((resolve) => socket.close(resolve));
    return port;
}
(async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-notification-integration-'));
    const datadir = path.join(directory, 'database'),
        port = await freePort(),
        password = crypto.randomBytes(16).toString('hex');
    await exec(
        path.join(bin, 'mysql_install_db.exe'),
        ['--datadir=' + datadir, '--port=' + port, '--password=' + password, '--silent'],
        { windowsHide: true, timeout: 60000 }
    );
    daemon = spawn(
        path.join(bin, 'mysqld.exe'),
        [
            '--defaults-file=' + path.join(datadir, 'my.ini'),
            '--bind-address=127.0.0.1',
            '--console',
            '--innodb-buffer-pool-size=64M',
        ],
        { windowsHide: true, stdio: 'ignore' }
    );
    for (let i = 0; i < 120; i++) {
        try {
            admin = await mysql.createConnection({
                host: '127.0.0.1',
                port,
                user: 'root',
                password,
                multipleStatements: true,
                dateStrings: true,
            });
            break;
        } catch {
            if (daemon.exitCode !== null) throw Error('MariaDB uji gagal dijalankan.');
            await sleep(100);
        }
    }
    assert(admin, 'Isolated MariaDB started');
    const upload = path.join(directory, 'node-upload'),
        phpUpload = path.join(directory, 'php-upload');
    Object.assign(process.env, {
        MGO_NOTIFICATION_TEST: '1',
        DB_HOST: '127.0.0.1',
        DB_PORT: String(port),
        DB_USER: 'root',
        DB_PASS: password,
        DB_NAME: 'mgo_product_test',
        JWT_SECRET: 'integration-only-secret',
        ABLY_API_KEY: '',
        ABLY_CHANNEL_PREFIX: 'mgo:notifications',
        BASE_PATH_UPLOAD: upload,
        MGO_PHP_TEST_UPLOAD: phpUpload,
        MGO_PHP_SOURCE: process.env.MGO_PHP_SOURCE || path.resolve(repo, '../MgoAll/admin'),
    });

    const sql = await fs.readFile(path.join(fixtures, 'notifications.sql'), 'utf8');
    async function reset(missing = false) {
        await admin.query(
            'DROP DATABASE IF EXISTS mgo_product_test; CREATE DATABASE mgo_product_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE mgo_product_test; ' +
                sql
        );
        if (missing) await admin.query('DROP TABLE store_notifications');
        for (const root of [upload, phpUpload]) {
            await fs.mkdir(path.join(root, 'temp/dataset'), { recursive: true });
            await fs.writeFile(
                path.join(root, 'temp/dataset/store_8.json'),
                JSON.stringify({ notifications_updated_at: 123, products_updated_at: 456 })
            );
        }
        await require('./fixtures/nativeAuth.cjs').seed(admin);
    }
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const token = require('./fixtures/nativeAuth.cjs').signToken;
    const auth = { Authorization: 'Bearer ' + token({ user_id: 1, store_id: 8, role: 'ADMIN' }) };
    async function request(path, method, body, query = {}, headers = auth) {
        const response = await fetch(
            'http://127.0.0.1:' +
                server.address().port +
                path +
                '?' +
                new URLSearchParams(query),
            {
                method,
                headers: {
                    Origin: 'http://localhost:5173',
                    Connection: 'close',
                    ...headers,
                    ...(body ? { 'Content-Type': 'application/json' } : {}),
                },
                body: body ? JSON.stringify(body) : undefined,
            }
        );
        return { status: response.status, headers: response.headers, body: await response.json() };
    }
    async function phpCase(config) {
        const result = await exec(php, [path.join(fixtures, 'notifications.php')], {
            env: { ...process.env, MGO_CASE: JSON.stringify(config) },
            windowsHide: true,
            timeout: 15000,
        });
        return JSON.parse(result.stdout);
    }
    let checks = 0;
    const cases = [
        ['/api/notifications', 'GET', 'notifications', 'index', null, {}],
        ['/api/notifications', 'GET', 'notifications', 'index', null, { before_id: 6 }],
        ['/api/notifications', 'GET', 'notifications', 'index', null, { expected_store_id: 14 }],
        ['/api/notifications', 'GET', 'notifications', 'index', null, { before_id: -1 }],
        ['/api/notifications/read', 'PUT', 'read_notification', 'read', { store_id: '8', id: '35' }, {}],
        ['/api/notifications/read', 'PUT', 'read_notification', 'read', { store_id: '8', all: '1', through_id: '34' }, {}],
        ['/api/notifications/read', 'PUT', 'read_notification', 'read', { store_id: '8', id: '99' }, {}],
        ['/api/notifications/read', 'PUT', 'read_notification', 'read', { store_id: '14', id: '99' }, {}],
        ['/api/notifications/read', 'PUT', 'read_notification', 'read', { store_id: '8' }, {}],
        ['/api/notifications', 'GET', 'notifications', 'index', null, {}, true],
        ['/api/notifications/read', 'PUT', 'read_notification', 'read', { store_id: '8', id: '35' }, {}, true],
    ];
    function normalized(value) {
        return JSON.parse(
            JSON.stringify(value).replace(
                /20[0-9]{2}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\+07:00)?/g,
                'TIME'
            )
        );
    }
    for (const [endpoint, method, action, handler, body, query, missing] of cases) {
        await reset(missing);
        const actual = await request(endpoint, method, body, query),
            after = missing
                ? []
                : (await admin.query('SELECT * FROM store_notifications ORDER BY id'))[0];
        if (action === 'notifications' && actual.body.data?.items?.length === 30) {
            assert.equal(actual.body.data.items[0].created_at, '2026-12-03T10:00:00+07:00');
            assert.equal(actual.body.data.next_cursor, 6);
            assert.equal(actual.body.data.unread_count, 35);
            assert(actual.body.data.items[2].message.includes('ARSIP103'));
            assert(actual.body.data.items[2].message.includes('Rp 5.000,20'));
            assert(actual.body.data.items[0].active);
            assert(!actual.body.data.items[4].active);
            assert.equal(actual.headers.get('X-MGO-Store-ID'), '8');
        }
        if (action === 'read_notification' && actual.body.success) {
            const cache = JSON.parse(
                await fs.readFile(path.join(upload, 'temp/dataset/store_8.json'), 'utf8')
            );
            assert(cache.notifications_updated_at > 123);
            assert.equal(cache.products_updated_at, 456);
            assert.equal(
                actual.headers.get('X-MGO-Notifications-Version'),
                String(cache.notifications_updated_at)
            );
        }
        await reset(missing);
        const expected = await phpCase({ handler, body: body || {}, query }),
            source = missing
                ? []
                : (await admin.query('SELECT * FROM store_notifications ORDER BY id'))[0];
        assert.equal(actual.status, expected.status, JSON.stringify([action, body, query]));
        assert.deepEqual(normalized(actual.body), normalized(expected.body), action);
        assert.deepEqual(normalized(after), normalized(source), action + ' database');
        checks++;
    }
    await reset();
    const user = { Authorization: 'Bearer ' + token({ user_id: 2, store_id: 8, role: 'USER' }) };
    const read = await request('/api/notifications/read', 'PUT', { store_id: '8', id: '35' }, {}, user);
    assert(read.body.success);
    const repeat = await request('/api/notifications/read', 'PUT', { store_id: '8', id: '35' });
    assert(repeat.body.success);
    assert.equal(repeat.body.data.unread_count, 34);
    await request('/api/notifications/read', 'PUT', { store_id: '8', all: '1', through_id: '34' });
    await admin.query(
        "INSERT INTO store_notifications(notification_type_id,store_id,created_at) VALUES(5,8,'2026-12-03 10:00:00')"
    );
    assert.equal((await request('/api/notifications', 'GET')).body.data.unread_count, 1);
    assert.equal((await request('/api/notifications', 'GET', undefined, {}, {})).status, 401);
    // Ably menggunakan key uji dan transport tiruan; tidak menghubungi layanan nyata.
    assert.deepEqual(
        (await request('/api/notifications/realtime', 'GET', undefined, { expected_store_id: 8 })).body.data,
        { enabled: false }
    );
    const env = require('../src/config/env'),
        fakeKey = 'test.key:secret-for-ably-test';
    env.ably.key = fakeKey;
    process.env.ABLY_API_KEY = fakeKey;
    const native = await request('/api/notifications/realtime', 'GET', undefined, { expected_store_id: 8 });
    assert.equal(native.headers.get('cache-control'), 'no-store');
    const legacy = await phpCase({ handler: 'realtime', query: { expected_store_id: 8 } });
    for (const result of [native, legacy]) {
        const data = result.body.data;
        assert.equal(data.channel, 'mgo:notifications:8');
        assert.equal(data.clientId, 'mgo:user:1');
        const claims = require('jsonwebtoken').verify(data.token, 'secret-for-ably-test', {
            algorithms: ['HS256'],
        });
        assert.equal(claims.exp - claims.iat, 900);
        assert.deepEqual(JSON.parse(claims['x-ably-capability']), {
            'mgo:notifications:8': ['subscribe'],
        });
        assert.equal(claims['x-ably-clientId'], 'mgo:user:1');
        assert(!JSON.stringify(data).includes(fakeKey));
    }
    assert.equal(
        (await request('/api/notifications/realtime', 'GET', undefined, { expected_store_id: 14 })).status,
        403
    );
    assert.equal(
        (await request('/api/notifications/realtime', 'GET', undefined, { expected_store_id: 8 }, {})).status,
        401
    );
    const queue = await phpCase({ mode: 'queue' });
    assert.deepEqual(Object.keys(queue), ['8']);
    const originalFetch = global.fetch,
        batches = [];
    global.fetch = async (url, options) => {
        if (String(url) === 'https://main.realtime.ably.net/messages?clientType=server') {
            assert.equal(
                options.headers.Authorization,
                'Basic ' + Buffer.from(fakeKey).toString('base64')
            );
            batches.push(JSON.parse(options.body));
            return new Response('[]', { status: 200 });
        }
        return originalFetch(url, options);
    };
    const cache = require('../src/utils/cacheHelpers');
    cache.updateStoreCache(8, 'notifications');
    cache.updateStoreCache(8, 'notifications');
    cache.updateStoreCache(14, 'products');
    for (let i = 0; i < 30 && !batches.length; i++) await sleep(10);
    assert.equal(batches.length, 1);
    assert.equal(batches[0].length, 1);
    assert.equal(batches[0][0].channels, 'mgo:notifications:8');
    assert.equal(batches[0][0].messages.name, 'changed');
    const current = JSON.parse(
        await fs.readFile(path.join(upload, 'temp/dataset/store_8.json'), 'utf8')
    );
    assert.deepEqual(batches[0][0].messages.data, {
        store_id: 8,
        version: current.notifications_updated_at,
    });

    cache.updateStoreCache(8, 'notifications');
    for (let i = 0; i < 30 && batches.length < 2; i++) await sleep(10);
    assert.equal(batches.length, 2);
    global.fetch = async (url, options) => {
        if (String(url) === 'https://main.realtime.ably.net/messages?clientType=server')
            throw Error('Offline test');
        return originalFetch(url, options);
    };
    cache.updateStoreCache(8, 'notifications');
    await sleep(100);
    assert(
        JSON.parse(await fs.readFile(path.join(upload, 'temp/dataset/store_8.json'), 'utf8'))
            .notifications_updated_at > current.notifications_updated_at
    );
    const orderQueue = await phpCase({ mode: 'orders_queue' });
    assert.deepEqual(Object.keys(orderQueue.orders).sort(), ['14', '8']);
    assert.deepEqual(orderQueue.notifications, []);
    batches.length = 0;
    global.fetch = async (url, options) => {
        if (String(url) === 'https://main.realtime.ably.net/messages?clientType=server') {
            batches.push(JSON.parse(options.body));
            return new Response('[]', { status: 200 });
        }
        return originalFetch(url, options);
    };
    cache.updateStoreCache(8, 'orders');
    cache.updateOrderTrigger(8, 101);
    cache.updateStoreCache(8, 'orders');
    cache.updateStoreCache(14, 'orders');
    await sleep(100);
    assert.equal(batches.length, 1);
    assert.equal(batches[0].length, 2);
    assert.deepEqual(
        batches[0].map((row) => row.messages.name),
        ['orders_changed', 'orders_changed']
    );
    assert.deepEqual(batches[0].map((row) => row.channels).sort(), [
        'mgo:notifications:14',
        'mgo:notifications:8',
    ]);
    assert.deepEqual(
        batches[0].map((row) => row.messages.data.store_id).sort((a, b) => a - b),
        [8, 14]
    );
    global.fetch = originalFetch;
    env.ably.key = '';
    process.env.ABLY_API_KEY = '';
    console.log(
        'PASS: Ably token isolation/expiry for PHP and Express, batch coalescing, PHP publisher queue and native cache, missing config and offline fallback.'
    );
    console.log(
        'PASS: ' +
            checks +
            ' focused PHP/Express notification comparisons; pagination, Center/archive messages, Jakarta timestamps, read-one/all, branch isolation, missing schema, cache version and authenticated USER. Artifacts: ' +
            directory
    );
})()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (server) {
            server.close();
            server.closeAllConnections();
        }
        if (pool) await pool.end();
        if (admin) {
            try {
                await admin.query('SHUTDOWN');
            } catch {}
            await admin.end();
        }
        if (daemon && daemon.exitCode === null) {
            await sleep(300);
            if (daemon.exitCode === null) daemon.kill();
        }
    });
