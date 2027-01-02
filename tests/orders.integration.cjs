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
let daemon, admin, pool, server;
async function freePort() {
    const socket = net.createServer();
    await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
    const port = socket.address().port;
    await new Promise((resolve) => socket.close(resolve));
    return port;
}
(async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-orders-integration-'));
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
            });
            break;
        } catch {
            if (daemon.exitCode !== null) throw Error('MariaDB uji gagal dijalankan.');
            await sleep(100);
        }
    }
    assert(admin, 'Isolated MariaDB started');
    const upload = path.join(directory, 'node-upload'),
        phpUpload = path.join(directory, 'php-upload'),
        sessions = path.join(directory, 'sessions');
    await fs.mkdir(sessions);
    Object.assign(process.env, {
        MGO_ORDER_TEST: '1',
        MGO_PRODUCT_TEST: '1',
        DB_HOST: '127.0.0.1',
        DB_PORT: String(port),
        DB_USER: 'root',
        DB_PASS: password,
        DB_NAME: 'mgo_product_test',
        ENCRYPTION_KEY: 'php-key-short-for-parity',
        JWT_SECRET: 'integration-only-secret',
        BASE_PATH_UPLOAD: upload,
        BASE_URL_UPLOAD: 'https://upload.example.test',
        PHP_SESSION_PATH: sessions,
        MGO_PHP_TEST_UPLOAD: phpUpload,
        MGO_PHP_SOURCE: process.env.MGO_PHP_SOURCE || path.resolve(repo, '../MgoAll/admin'),
    });

    const sql =
        (await fs.readFile(path.join(fixtures, 'products.sql'), 'utf8')) +
        '\n' +
        (await fs.readFile(path.join(fixtures, 'orders.sql'), 'utf8'));
    const marker = {
        orders_updated_at: 2000000000,
        products_updated_at: 500,
        notifications_updated_at: 123,
    };
    async function reset() {
        await admin.query(
            'DROP DATABASE IF EXISTS mgo_product_test; CREATE DATABASE mgo_product_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE mgo_product_test; ' +
                sql
        );
        for (const root of [upload, phpUpload]) {
            await fs.mkdir(path.join(root, 'temp/dataset'), { recursive: true });
            await fs.mkdir(path.join(root, 'temp/orders'), { recursive: true });
            await fs.writeFile(
                path.join(root, 'temp/dataset/store_8.json'),
                JSON.stringify(marker)
            );
            await fs.writeFile(
                path.join(root, 'temp/dataset/store_14.json'),
                JSON.stringify({ maklun_updated_at: 2000000000, notifications_updated_at: 123 })
            );
            await fs.writeFile(
                path.join(root, 'temp/orders/store_8.json'),
                JSON.stringify({ '101': 2000000000, '102': 2000000000, '104': 2000000000 })
            );
        }
        await require('./fixtures/nativeAuth.cjs').seed(admin);
    }
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function phpCase(config, fixture = 'orders.php') {
        const result = await exec(php, [path.join(fixtures, fixture)], {
            env: { ...process.env, MGO_CASE: JSON.stringify(config) },
            windowsHide: true,
            timeout: 15000,
        });
        return JSON.parse(result.stdout);
    }
    const credentials = await phpCase({ mode: 'cookies' }, 'products.php');
    credentials.header +=
        '; mgo_api_token=' +
        require('./fixtures/nativeAuth.cjs').signToken({ user_id: 1, store_id: 8, role: 'ADMIN' });
    const token = require('./fixtures/nativeAuth.cjs').signToken;
    async function request(path, method, body, auth = { Cookie: credentials.header }, query = {}) {
        const response = await fetch(base + path + '?' + new URLSearchParams(query), {
            method,
            headers: {
                Origin: 'http://localhost:5173',
                Connection: 'close',
                ...auth,
                ...(body ? { 'Content-Type': 'application/json' } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(10000),
        });
        const text = await response.text();
        return {
            status: response.status,
            headers: response.headers,
            body: text ? JSON.parse(text) : null,
        };
    }
    let checks = 0;
    const baseItem = { order_id: 104, judul: 'BARANG UJI', quantity: 1, finishing: '-', diskon: 0 };
    const priceCases = [
        { ...baseItem, product_id: 80, panjang: 0.6, lebar: 1.6, finishing: '100' },
        { ...baseItem, product_id: 80, panjang: 0.25, lebar: 0.25 },
        { ...baseItem, product_id: 81, panjang: 0.8, lebar: 2, finishing: '102', diskon: 500 },
        { ...baseItem, product_id: 82, finishing: '101' },
        { ...baseItem, product_id: 82, finishing: '101', panjang: 0.21, lebar: 0.297 },
        {
            ...baseItem,
            product_id: 211,
            laser_product_id: 82,
            size: 'KECIL',
            finishing: '101',
            quantity: 26,
        },
        {
            ...baseItem,
            product_id: 211,
            laser_product_id: 82,
            size: 'BESAR',
            finishing: '101',
            quantity: 12,
        },
        { ...baseItem, product_id: 210, product_variant_id: 2100, size: 'S', quantity: 11 },
        { ...baseItem, product_id: 210, product_variant_id: 2101, size: 'XL', quantity: 11 },
        { ...baseItem, product_id: 212, quantity: 11 },
        { ...baseItem, product_id: 212, quantity: 22 },
        { ...baseItem, product_id: 300, kiloan: 1.25 },
        { ...baseItem, product_id: 405, kiloan: 1.5 },
        { ...baseItem, product_id: 301, panjang: 2, lebar: 0.5 },
        { ...baseItem, product_id: 400, panjang: 2, lebar: 0.58 },
        { ...baseItem, product_id: 401, panjang: 2, lebar: 0.58 },
        { ...baseItem, product_id: 402, waktu: 5 },
        { ...baseItem, product_id: 402, waktu: 90 },
        { ...baseItem, product_id: 403, waktu: 30 },
        { ...baseItem, product_id: 404, panjang: 1, lebar: 1 },
        { ...baseItem, product_id: 406, panjang: 0.25, lebar: 0.25 },
        { ...baseItem, product_id: 407, size: 'XL' },
        { ...baseItem, product_id: 200, quantity: 2 },
        { ...baseItem, product_id: 201, quantity: 3, diskon: 500.2 },
        { ...baseItem, item_type: 'finishing', finishing_id: 101, quantity: 3 },
        {
            ...baseItem,
            item_type: 'finishing',
            finishing_id: 103,
            panjang: 1.5,
            lebar: 2,
            quantity: 2,
            diskon: 0.2,
        },
        { ...baseItem, product_id: 999 },
        { ...baseItem, product_id: 90 },
        { ...baseItem, product_id: 210 },
        { ...baseItem, product_id: 80, finishing: '900' },
        { ...baseItem, product_id: 80, panjang: 1, lebar: 2, finishing: '100' },
        { ...baseItem, product_id: 300, kiloan: 0 },
        { ...baseItem, product_id: 402, waktu: 0 },
        { ...baseItem, product_id: 82, diskon: '1.234' },
        { ...baseItem, item_type: 'finishing', finishing_id: 103 },
        { ...baseItem, product_id: 211, size: 'WRONG', laser_product_id: 82, finishing: '101' },
    ];
    for (const body of priceCases) {
        const actual = await request('/api/order-prices', 'POST', body),
            expected = await phpCase({ handler: 'fullPrice', body });
        assert.equal(actual.status, expected.status);
        // Prefix debug pada validasi PHP lama sengaja tidak diteruskan ke aplikasi.
        if (typeof expected.body.message === 'string')
            expected.body.message = expected.body.message.replace(/^Debug fullPrice: /, '');
        assert.deepEqual(actual.body, expected.body, 'Price ' + JSON.stringify(body));
        checks++;
    }
    console.log('Price comparison passed:', checks);
    const listQuery = { start_date: '2030-01-01', end_date: '2030-01-05' };
    for (const [id, role, limit] of [
        [1, 'ADMIN', 0],
        [1, 'ADMIN', 1],
        [2, 'USER', 1],
        [4, 'PRODUKSI', 0],
        [5, 'SETTING', 1],
    ]) {
        await reset();
        await admin.query('UPDATE user_setting SET customer_limit=? WHERE user_id=?', [limit, id]);
        const actual = await request(
                '/api/orders',
                'GET',
                undefined,
                { Authorization: 'Bearer ' + token({ user_id: id, store_id: 8, role }) },
                listQuery
            ),
            expected = await phpCase({ handler: 'index', user: id, role, query: listQuery });
        assert.deepEqual(actual.body, expected.body, 'List ' + role + limit);
        checks++;
    }
    await reset();
    for (const order of [101, 102, 104]) {
        const actual = await request(`/api/orders/${order}`, 'GET', undefined, undefined, {
                order_id: order,
                unit_schema: 4,
            }),
            expected = await phpCase({
                handler: 'orderDetail',
                query: { order_id: order, unit_schema: 4 },
            });
        assert.deepEqual(actual.body, expected.body, 'Detail ' + order);
        checks++;
    }
    for (const name of ['', 'TE', 'TEST', 'CLIENT']) {
        const actual = await request('/api/orders/history/names', 'GET', undefined, undefined, { name }),
            expected = await phpCase({ handler: 'getHistoryNameAndNomor', query: { name } });
        assert.deepEqual(actual.body, expected.body);
        checks++;
    }
    function normalize(value, field = '') {
        if (value instanceof Date) {
            if (value.getFullYear() < 2030) return '<now>';
            return value.toISOString();
        }
        if (Array.isArray(value)) return value.map((v) => normalize(v));
        if (value && typeof value === 'object')
            return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v, k)]));
        if (
            ['tier_price_data', 'product_variant_data', 'data'].includes(field) &&
            typeof value === 'string'
        ) {
            try {
                return normalize(JSON.parse(value));
            } catch {}
        }
        if (field === 'created_at' && value) return '<now>';
        return value;
    }
    const tables = [
        'orders',
        'order_items',
        'products',
        'finishings',
        'projects',
        'payment',
        'note_orders',
        'diskon_order_items',
        'nomorator_sessions',
        'store_notifications',
    ];
    async function state() {
        const result = {};
        for (const table of tables) {
            try {
                const [rows] = await admin.query('SELECT * FROM ' + table);
                result[table] = normalize(rows);
            } catch (e) {
                if (e.code !== 'ER_NO_SUCH_TABLE') throw e;
                result[table] = '<missing>';
            }
        }
        return result;
    }
    async function cacheState(root) {
        const result = {};
        for (const directory of ['dataset', 'orders']) {
            const folder = path.join(root, 'temp', directory);
            for (const file of await fs.readdir(folder)) {
                const data = JSON.parse(await fs.readFile(path.join(folder, file)));
                result[directory + '/' + file] = Object.fromEntries(
                    Object.entries(data).map(([key, value]) => [
                        key,
                        Number(value) < 2000000000 && directory === 'orders' ? '<now>' : value,
                    ])
                );
            }
        }
        return result;
    }
    const writes = [
        [
            'create_order',
            'create',
            {
                customer_name: 'ORDER BARU',
                nomor: '08999',
                deadline: '2035-01-02 13:00:00',
                date: '2030-01-02 12:00:00',
                user_id: 1,
                system: 'OFFLINE',
            },
        ],
        [
            'create_order',
            'create',
            {
                customer_name: 'ORDER ONLINE',
                nomor: '08999',
                deadline: '2035-01-02 13:00:00',
                date: '2030-01-02 12:00:00',
                user_id: 2,
                system: 'ONLINE',
            },
        ],
        ['create_order', 'create', { customer_name: '', user_id: 0, deadline: '2020-01-01' }],
        [
            'update_order',
            'update',
            {
                order_id: 101,
                customer_name: 'NAMA BARU',
                nomor: '08777',
                deadline: '2035-01-03 12:00:00',
                date: '2030-01-02 12:00:00',
                user_id: 2,
                system: 'ONLINE',
            },
        ],
        ['update_customer_note', 'createNote', { order_id: 101, note: ' CATATAN BARU ' }],
        ['update_customer_note', 'createNote', { order_id: 104, note: 'CATATAN PERTAMA' }],
        ['update_detail_note', 'createNoteDetail', { order_id: 101, note: 'CATATAN BARU OP' }],
        ['update_detail_note', 'createNoteDetail', { order_id: 104, note: 'CATATAN PERTAMA OP' }],
        ['update_project', 'updateProject', { order_id: '101,102', status: 'PRINT', user_id: 1 }],
        ['delete_order_discount', 'deleteDiscount', { order_id: 101, product_id: 213 }],
        ['delete_order_discount', 'deleteDiscount', { order_id: 101, product_id: 80 }],
        ['trigger_order_update', 'triggerOrderUpdate', { order_id: 101 }],
        ...priceCases.slice(0, 26).map((body) => ['create_order_item', 'createItem', body]),
        ['delete_order_item', 'deleteItem', { order_item_id: 10 }],
        ['delete_order_item', 'deleteItem', { order_item_id: 13 }],
        [
            'update_item',
            'updateItem',
            { ...baseItem, order_id: 102, order_item_id: 11, product_id: 212, quantity: 11 },
        ],
        ['update_maklun', 'updateMaklun', { order_id: 101, order_item_id: 13, store_id: 14 }],
        ['update_maklun', 'updateMaklun', { order_id: 101, order_item_id: 10, store_id: 14 }],
        ['update_maklun', 'updateMaklun', { order_id: 101, order_item_id: 10, store_id: 0 }],
        ['update_maklun', 'updateMaklun', { order_id: 101, order_item_id: 10, store_id: 8 }],
        ['update_maklun', 'updateMaklun', { order_id: 102, order_item_id: 10, store_id: 14 }],
        [
            'update_maklun_process',
            'updateMaklunProcess',
            { order_item_id: 10, status: 'DIJAHIT' },
            14,
            3,
        ],
    ];
    for (const [action, handler, body, store = 8, user = 1] of writes) {
        await reset();
        const auth =
            store === 8
                ? { Cookie: credentials.header }
                : {
                      Authorization:
                          'Bearer ' + token({ user_id: user, store_id: store, role: 'ADMIN' }),
                  };
        const method =
            action === 'create_order' ||
            action === 'create_order_item' ||
            action === 'trigger_order_update'
                ? 'POST'
                : action === 'delete_order' || action === 'delete_order_item'
                  ? 'DELETE'
                  : 'PUT';
        const endpoint =
            action === 'create_order'
                ? '/api/orders'
                : action === 'create_order_item'
                  ? `/api/orders/${body.order_id}/items`
                  : action === 'delete_order'
                    ? `/api/orders/${body.order_id}`
                    : action === 'delete_order_item'
                      ? `/api/order-items/${body.order_item_id}`
                      : action === 'delete_order_discount'
                        ? `/api/orders/${body.order_id}/discount`
                        : action === 'update_order'
                          ? `/api/orders/${body.order_id}`
                          : action === 'update_customer_note'
                            ? `/api/orders/${body.order_id}/customer-note`
                            : action === 'update_detail_note'
                              ? `/api/orders/${body.order_id}/detail-note`
                              : action === 'update_item'
                                ? `/api/order-items/${body.order_item_id}`
                                : action === 'trigger_order_update'
                                  ? '/api/orders/update-trigger'
                                  : action === 'update_maklun'
                            ? `/api/orders/${body.order_id}/maklun`
                            : action === 'update_maklun_process'
                              ? `/api/order-items/${body.order_item_id}/maklun-process`
                              : action === 'update_project'
                                ? '/api/orders/project'
                                : '/api/order-prices';
        const actual = await request(endpoint, method, body, auth),
            actualState = await state(),
            actualCache = await cacheState(upload);
        await reset();
        const expected = await phpCase({ handler, body, store, user }),
            expectedState = await state(),
            expectedCache = await cacheState(phpUpload);
        if (actual.body?.data?.id) {
            const decoded = await phpCase({ mode: 'decrypt', value: actual.body.data.id });
            assert.equal(Number(decoded.id), actual.body.data.order_id);
            actual.body.data.id = '<encrypted>';
            expected.body.data.id = '<encrypted>';
        }
        assert.equal(actual.status, expected.status, action + ' ' + JSON.stringify(body));
        assert.deepEqual(actual.body, expected.body, action + ' ' + JSON.stringify(body));
        assert.deepEqual(actualState, expectedState, action + ' DB ' + JSON.stringify(body));
        assert.deepEqual(actualCache, expectedCache, action + ' cache ' + JSON.stringify(body));
        checks++;
    }
    async function scenario(name, steps, setup = '') {
        async function execute(backend) {
            await reset();
            if (setup) await admin.query(setup);
            const results = [];
            for (const step of steps) {
                if (step.sql) {
                    await admin.query(step.sql);
                    continue;
                }
                const { action, handler, body, store = 8, user = 1 } = step;
                const method =
                    action === 'create_order' ||
                    action === 'create_order_item' ||
                    action === 'trigger_order_update'
                        ? 'POST'
                        : action === 'delete_order' || action === 'delete_order_item'
                          ? 'DELETE'
                          : 'PUT';
                const endpoint =
                    action === 'create_order'
                        ? '/api/orders'
                        : action === 'create_order_item'
                          ? `/api/orders/${body.order_id}/items`
                          : action === 'delete_order'
                            ? `/api/orders/${body.order_id}`
                            : action === 'delete_order_item'
                              ? `/api/order-items/${body.order_item_id}`
                              : action === 'delete_order_discount'
                                ? `/api/orders/${body.order_id}/discount`
                                : action === 'update_order'
                                  ? `/api/orders/${body.order_id}`
                                  : action === 'update_customer_note'
                                    ? `/api/orders/${body.order_id}/customer-note`
                                    : action === 'update_detail_note'
                                      ? `/api/orders/${body.order_id}/detail-note`
                                      : action === 'update_item'
                                        ? `/api/order-items/${body.order_item_id}`
                                        : action === 'trigger_order_update'
                                          ? '/api/orders/update-trigger'
                                          : action === 'update_maklun'
                                    ? `/api/orders/${body.order_id}/maklun`
                                    : action === 'update_maklun_process'
                                      ? `/api/order-items/${body.order_item_id}/maklun-process`
                                      : action === 'update_project'
                                        ? '/api/orders/project'
                                        : '/api/order-prices';
                const response =
                    backend === 'node'
                        ? await request(
                              endpoint,
                              method,
                              body,
                              store === 8
                                  ? { Cookie: credentials.header }
                                  : {
                                        Authorization:
                                            'Bearer ' +
                                            token({
                                                user_id: user,
                                                store_id: store,
                                                role: 'ADMIN',
                                            }),
                                    }
                          )
                        : await phpCase({ handler, body, store, user });
                results.push({
                    status: response.status,
                    body: response.body,
                    state: await state(),
                    cache: await cacheState(backend === 'node' ? upload : phpUpload),
                });
            }
            return results;
        }
        const actual = await execute('node'),
            expected = await execute('php');
        assert.deepEqual(actual, expected, name);
        checks += actual.length;
    }
    const step = (action, handler, body) => ({ action, handler, body });
    await scenario(
        'tier changes and fixed rules',
        [
            step('create_order_item', 'createItem', {
                ...baseItem,
                product_id: 80,
                panjang: 0.5,
                lebar: 1,
                quantity: 1,
            }),
            { sql: 'UPDATE product_price_tiers SET price=9000 WHERE product_id=80' },
            step('create_order_item', 'createItem', {
                ...baseItem,
                product_id: 80,
                judul: 'BARANG KEDUA',
                panjang: 0.5,
                lebar: 1,
                quantity: 1001,
            }),
            step('update_item', 'updateItem', {
                ...baseItem,
                product_id: 80,
                order_item_id: 14,
                panjang: 0.5,
                lebar: 1,
                quantity: 2,
            }),
            step('delete_order_item', 'deleteItem', { order_item_id: 15 }),
            step('order_detail', 'orderDetail', null),
        ].slice(0, 5),
        'UPDATE products SET stock=10000 WHERE product_id=80'
    );
    await scenario('variant pricing and stock refund', [
        step('create_order_item', 'createItem', {
            ...baseItem,
            product_id: 210,
            product_variant_id: 2100,
            size: 'S',
            quantity: 6,
        }),
        step('create_order_item', 'createItem', {
            ...baseItem,
            product_id: 210,
            product_variant_id: 2100,
            judul: 'KEDUA',
            size: 'S',
            quantity: 6,
        }),
        { sql: 'UPDATE product_variants SET price=80000 WHERE id=2100' },
        step('update_item', 'updateItem', {
            ...baseItem,
            product_id: 210,
            product_variant_id: 2100,
            order_item_id: 14,
            size: 'S',
            quantity: 1,
            diskon: 500,
        }),
        step('delete_order_item', 'deleteItem', { order_item_id: 15 }),
    ]);
    await scenario('promotion per row', [
        step('create_order_item', 'createItem', { ...baseItem, product_id: 212, quantity: 6 }),
        step('create_order_item', 'createItem', { ...baseItem, product_id: 212, quantity: 6 }),
        step('update_item', 'updateItem', {
            ...baseItem,
            product_id: 212,
            order_item_id: 14,
            quantity: 11,
        }),
        step('delete_order_item', 'deleteItem', { order_item_id: 14 }),
    ]);
    await scenario('bundle preserves definition and returns stocks', [
        step('create_order_item', 'createItem', { ...baseItem, product_id: 200, quantity: 2 }),
        { sql: 'UPDATE product_bundles SET price=80000 WHERE id=1' },
        step('update_item', 'updateItem', {
            ...baseItem,
            product_id: 200,
            order_item_id: 14,
            quantity: 3,
        }),
        step('delete_order_item', 'deleteItem', { order_item_id: 14 }),
    ]);
    await scenario('standalone finishing overstock rollback', [
        step('create_order_item', 'createItem', {
            ...baseItem,
            item_type: 'finishing',
            finishing_id: 103,
            panjang: 1.5,
            lebar: 2,
            quantity: 1,
        }),
        step('update_item', 'updateItem', {
            ...baseItem,
            item_type: 'finishing',
            finishing_id: 103,
            order_item_id: 14,
            panjang: 1.5,
            lebar: 2,
            quantity: 2,
        }),
        step('update_item', 'updateItem', {
            ...baseItem,
            item_type: 'finishing',
            finishing_id: 103,
            order_item_id: 14,
            panjang: 1,
            lebar: 1,
            quantity: 1,
        }),
        step('delete_order_item', 'deleteItem', { order_item_id: 14 }),
    ]);
    await scenario(
        'deleted legacy product refunds finishing',
        [step('delete_order_item', 'deleteItem', { order_item_id: 10 })],
        'DELETE FROM products WHERE product_id=80'
    );
    await scenario('negative legacy discount preserves rounding', [
        step('create_order_item', 'createItem', { ...baseItem, product_id: 407, diskon: 65000.2 }),
    ]);
    await scenario('operator note access', [
        step('update_detail_note', 'createNoteDetail', { order_id: 101, note: 'EDIT SATU' }),
        step('update_detail_note', 'createNoteDetail', { order_id: 101, note: 'EDIT DUA' }),
        step('update_detail_note', 'createNoteDetail', {
            order_id: 101,
            note: 'EDIT ALL',
            access: 'all',
        }),
    ]);
    await scenario(
        'notification failure rolls back assignment',
        [step('update_maklun', 'updateMaklun', { order_id: 101, order_item_id: 13, store_id: 14 })],
        "DELETE FROM notification_types WHERE code='MAKLUN_IN'"
    );
    await scenario(
        'missing notification schema remains compatible',
        [step('update_maklun', 'updateMaklun', { order_id: 101, order_item_id: 13, store_id: 14 })],
        'DROP TABLE store_notifications;DROP TABLE notification_types'
    );
    await scenario(
        'missing maklun process schema',
        [
            {
                action: 'update_maklun_process',
                handler: 'updateMaklunProcess',
                body: { order_item_id: 10, status: 'PRINT' },
                store: 14,
                user: 3,
            },
        ],
        'ALTER TABLE order_items DROP maklun_process'
    );
    await reset();
    const beforeRollback = await state();
    await admin.query(
        "CREATE TRIGGER fail_order_item BEFORE INSERT ON order_items FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test rollback'"
    );
    const failedSave = await request('/api/orders/104/items', 'POST', {
        ...baseItem,
        product_id: 210,
        product_variant_id: 2100,
        size: 'S',
        diskon: 500,
    });
    assert.equal(failedSave.status, 500);
    assert.deepEqual(
        await state(),
        beforeRollback,
        'Item, discount, stock, total and payment rollback'
    );
    assert.deepEqual(
        await cacheState(upload),
        await cacheState(phpUpload),
        'Failed transaction does not change cache'
    );
    await reset();
    const beforeCreate = await state();
    await admin.query(
        "CREATE TRIGGER fail_project BEFORE INSERT ON projects FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test rollback'"
    );
    const failedCreate = await request('/api/orders', 'POST', {
        customer_name: 'ATOMIC CREATE',
        deadline: '2035-01-02',
        user_id: 1,
    });
    assert.equal(failedCreate.status, 500);
    assert.deepEqual(await state(), beforeCreate, 'New order, project and nomorator rollback');
    await reset();
    const beforeScope = await state();
    for (const [endpoint, method, action, body] of [
        ['/api/orders/103/items', 'POST', 'create_order_item', { ...baseItem, order_id: 103, product_id: 407 }],
        ['/api/orders/103', 'PUT', 'update_order', { order_id: 103, customer_name: 'NO', user_id: 1 }],
        ['/api/orders/103/customer-note', 'PUT', 'update_customer_note', { order_id: 103, note: 'NO' }],
        ['/api/orders/project', 'PUT', 'update_project', { order_id: 103, status: 'NO' }],
    ]) {
        const response = await request(endpoint, method, body);
        assert.equal(response.body.success, false, action);
        assert.deepEqual(await state(), beforeScope, action + ' scope');
    }
    assert.equal(
        (await request('/api/orders/103', 'GET', undefined, undefined, { order_id: 103 })).body.success,
        false
    );
    assert.equal(
        (await request('/api/order-prices', 'POST', { ...baseItem, order_id: 103, product_id: 407 })).body
            .success,
        false
    );
    assert.equal((await request('/api/orders', 'GET', undefined, {}, listQuery)).status, 401);
    await admin.query('UPDATE users SET store_id=14 WHERE user_id=1');
    assert.equal((await request('/api/orders', 'GET', undefined, undefined, listQuery)).status, 401);
    await reset();
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal(
        (await request('/api/orders', 'GET', undefined, { Cookie: 'PHPSESSID=' + sid }, listQuery)).status,
        401
    );
    const form = new FormData();
    form.set('order_id', '104');
    form.set('product_id', '407');
    form.set('judul', 'MULTIPART');
    form.set('quantity', '1');
    const multipart = await fetch(base + '/api/orders/104/items', {
        method: 'POST',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
        },
        body: form,
    });
    assert.equal((await multipart.json()).success, true);
    const alias = await request('/api/order-prices', 'POST', { ...baseItem, product_id: 407 });
    assert.equal(alias.body.success, true);
    assert.deepEqual(await phpCase({ mode: 'obsolete' }), { implemented: false });
    assert.equal((await request('/api/orders/101', 'DELETE', { order_id: 101 })).status, 404);
    const cacheHelper = require('../src/utils/cacheHelpers');
    cacheHelper.updateOrderTrigger(8, 101);
    await reset();
    await admin.query('UPDATE products SET stock=1 WHERE product_id=407');
    const racedItems = await Promise.all(
        [104, 102].map((order_id) =>
            request('/api/orders/' + order_id + '/items', 'POST', {
                ...baseItem,
                order_id,
                product_id: 407,
                judul: 'CONCURRENT',
            })
        )
    );
    assert.equal(
        racedItems.filter((row) => row.body.success).length,
        1,
        'Only one request can consume final stock'
    );
    assert.equal(
        Number((await admin.query('SELECT stock FROM products WHERE product_id=407'))[0][0].stock),
        0
    );
    await reset();
    const racedOrders = await Promise.all(
        ['A', 'B'].map((name) =>
            request('/api/orders', 'POST', {
                customer_name: 'CONCURRENT ' + name,
                deadline: '2035-01-02',
                user_id: 1,
                date: '2030-01-02 12:00:00',
            })
        )
    );
    assert(racedOrders.every((row) => row.body.success));
    const [numbers] = await admin.query(
        "SELECT nomorator FROM orders WHERE customer_name LIKE 'CONCURRENT %' ORDER BY nomorator"
    );
    assert.deepEqual(
        numbers.map((row) => row.nomorator),
        ['100101', '100102']
    );
    const covered = new Set([
        'get_orders',
        'order_detail',
        'history_name_and_nomor',
        'full_price_item',
        'item_price',
        ...writes.map((row) => row[0]),
    ]);
    for (const action of Object.keys(require('../src/routes/OrderRoutes')))
        assert(covered.has(action), 'Uncovered ' + action);
    console.log(
        `PASS: ${checks} PHP/Express Order comparisons; pricing, reads, writes, stocks, payment status and cache. Artifacts: ${directory}`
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
            if (daemon.exitCode === null) {
                daemon.kill();
                await new Promise((resolve) => {
                    daemon.once('exit', resolve);
                    setTimeout(resolve, 3000);
                });
            }
        }
    });
