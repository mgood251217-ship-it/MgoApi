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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-report-integration-'));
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
        phpUpload = path.join(directory, 'php-upload'),
        sessions = path.join(directory, 'sessions');
    await fs.mkdir(sessions);
    Object.assign(process.env, {
        MGO_REPORT_TEST: '1',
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
    delete process.env.PHP_CACHE_HELPER;
    const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
    const previous = new Date(today + 'T00:00:00Z');
    previous.setUTCDate(previous.getUTCDate() - 1);
    const sql = (
        (await fs.readFile(path.join(fixtures, 'payments.sql'), 'utf8')) +
        '\n' +
        (await fs.readFile(path.join(fixtures, 'finance.sql'), 'utf8')) +
        '\n' +
        (await fs.readFile(path.join(fixtures, 'reports.sql'), 'utf8'))
    )
        .replaceAll('{{TODAY}}', today)
        .replaceAll('{{PREVIOUS}}', previous.toISOString().slice(0, 10));
    const marker = {
        finance_updated_at: 2000000000,
        products_updated_at: 500,
        notifications_updated_at: 123,
    };
    const image = await require('sharp')({
        create: { width: 24, height: 24, channels: 4, background: '#234567' },
    })
        .png()
        .toBuffer();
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
                path.join(root, 'temp/orders/store_8.json'),
                JSON.stringify(
                    Object.fromEntries(
                        [101, 102, 104, 105, 106, 107, 108].map((id) => [id, 2000000000])
                    )
                )
            );
            await fs.writeFile(
                path.join(root, 'temp/dataset/store_14.json'),
                JSON.stringify(marker)
            );
            await fs.writeFile(
                path.join(root, 'temp/orders/store_14.json'),
                JSON.stringify({ '103': 2000000000 })
            );
            const folder = path.join(root, 'image/buktitf/CABANG', ...today.split('-'));
            await fs.mkdir(folder, { recursive: true });
            await fs.writeFile(path.join(folder, 'existing.png'), image);
            const proof = path.join(root, 'image/bukti/CABANG', ...today.split('-'));
            await fs.mkdir(proof, { recursive: true });
            await fs.writeFile(path.join(proof, 'existing.png'), image);
            await fs.writeFile(
                path.join(root, 'image/buktitf/CABANG/legacy.jpg'),
                await require('sharp')(image).jpeg().toBuffer()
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
    async function phpCase(config, fixture = 'reports.php') {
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
        return {
            status: response.status,
            headers: response.headers,
            body: await response.text().then((text) => (text ? JSON.parse(text) : null)),
        };
    }
    let checks = 0;
    const routes = {
        report: 'index',
        transactions_detail: 'transactionsDetail',
        all_detail_order: 'allDetailOrderByIntervalDate',
        piutang: 'piutang',
        transactions_capture: 'transactionsCapture',
        order_analysis: 'orderAnalysis',
        omset_item: 'omsetItem',
        product_used: 'productUsed',
        statistics: 'statistics',
        order_archive: 'orderArchive',
        maklun: 'maklun',
    };
    const paths = {
        report: '/api/reports',
        transactions_detail: '/api/reports/transactions',
        all_detail_order: '/api/reports/orders/detail',
        piutang: '/api/reports/receivables',
        transactions_capture: '/api/reports/transactions/capture',
        order_analysis: '/api/reports/orders/analysis',
        omset_item: '/api/reports/orders/revenue',
        product_used: '/api/reports/products/used',
        statistics: '/api/reports/statistics',
        order_archive: '/api/reports/orders/archive',
        maklun: '/api/reports/maklun',
    };
    async function compare(action, query = {}, auth, config = {}) {
        const actual = await request(paths[action], 'GET', undefined, auth, query),
            expected = await phpCase({ handler: routes[action], query, ...config });
        assert.equal(actual.status, 200, action + ': ' + JSON.stringify(actual.body));
        assert.deepEqual(actual.body, expected, action + ' ' + JSON.stringify(query));
        checks++;
    }
    for (const action of Object.keys(routes)) await compare(action);
    const interval = { start_date: previous.toISOString().slice(0, 10), end_date: today };
    for (const action of Object.keys(routes)) await compare(action, interval);
    for (const action of Object.keys(routes))
        await compare(action, { start_date: '2000-01-01', end_date: '2000-01-02' });
    for (const search of ['CUSTOMER', '000101', 'NOT FOUND', "' OR 1=1 --", '0', '__proto__'])
        await compare('transactions_detail', { ...interval, search });
    const model = require('../src/models/Report');
    const modelCases = [
        [
            'getPaymentSummary',
            [8, today, today.slice(0, 7) + '-01 00:00:00', today.slice(0, 7) + '-31 23:59:59'],
        ],
        ['getProductSales', [8, interval.start_date + ' 00:00:00', today + ' 23:59:59']],
        ['getUnusedProducts', [8, [1, 2, 3]]],
        ['getUnusedProducts', [8, []]],
        ['getDebtSummary', [8]],
        ['getLatestFinance', [8]],
        ['getLatestFinance', [999]],
        ['getTopPickupUser', [8, interval.start_date + ' 00:00:00', today + ' 23:59:59']],
        ['getTopOrderUser', [8, interval.start_date + ' 00:00:00', today + ' 23:59:59']],
        ['getReceivables', [8]],
        ['getPaymentsByIntervalDate', [8, interval.start_date + ' 00:00:00', today + ' 23:59:59']],
        ['getFirstPayments', [[101, 104, 105]]],
        ['getFirstPayments', [[]]],
        ['getOrderChart30', [8]],
        ['getPaymentChart365', [8]],
        ['getPaymentTotals', [8]],
        ['getTopCustomer', [8]],
        [
            'getTransactionOrders',
            [8, interval.start_date + ' 00:00:00', today + ' 23:59:59', 'CUSTOMER'],
        ],
        ...[
            'getTransactionItems',
            'getOrderPayments',
            'getOrderTransfers',
            'getOrderNotes',
            'getMaklunFinishingNames',
            'getMaklunFinishingPrices',
        ].flatMap((name) => [
            [name, [[101, 102, 104, 999]]],
            [name, [[]]],
        ]),
        ...[
            'getReceiverCounts',
            'getPickupCounts',
            'getSettingCounts',
            'getUserPayments',
            'getMaklunIn',
            'getMaklunOut',
        ].map((name) => [name, [8, interval.start_date + ' 00:00:00', today + ' 23:59:59']]),
    ];
    for (const [method, args] of modelCases) {
        const expected = await phpCase({ mode: 'model', method, args });
        assert.deepEqual({ value: await model[method](...args) }, expected, method);
        checks++;
    }
    // Snapshot of dependent order queries includes joined variant/material and deleted rows.
    for (const [method, args] of [
        [
            'getDetailedOrderByIntervalDate',
            [8, interval.start_date + ' 00:00:00', today + ' 23:59:59'],
        ],
        ['getOrderArchive', [8, interval.start_date + ' 00:00:00', today + ' 23:59:59']],
    ]) {
        const expected = await phpCase({ mode: 'model', class: 'Order', method, args });
        const orderConnection = {
            query: (sql, values) =>
                pool.query(typeof sql === 'string' ? { sql, dateStrings: true } : sql, values),
        };
        const actual = await require('../src/models/Order')[method](...args, orderConnection);
        assert.deepEqual({ value: actual }, expected, method);
        checks++;
    }
    const allRoutes = require('../src/routes/ReportRoutes');
    assert.deepEqual(Object.keys(allRoutes).sort(), Object.keys(routes).sort());
    assert.equal((await request('/api/reports/activity', 'GET')).status, 404);
    assert.equal((await request('/api/reports', 'GET', undefined, {})).status, 401);
    for (const action of Object.keys(routes)) {
        const auth = {
            Authorization: 'Bearer ' + token({ user_id: 2, store_id: 8, role: 'USER' }),
        };
        const response = await request(paths[action], 'GET', undefined, auth);
        assert.equal(response.status, action === 'maklun' ? 200 : 403, action + ' permission');
    }
    for (const action of Object.keys(routes))
        await compare(
            action,
            interval,
            { Authorization: 'Bearer ' + token({ user_id: 3, store_id: 14, role: 'ADMIN' }) },
            { store: 14, name: 'LAIN' }
        );
    assert.equal(
        (
            await request('/api/reports', 'GET', undefined, {
                Authorization: 'Bearer ' + token({ user_id: 1, store_id: 14, role: 'ADMIN' }),
            })
        ).status,
        401
    );
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal((await request('/api/reports', 'GET', undefined, { Cookie: 'PHPSESSID=' + sid })).status, 401);
    await admin.query("UPDATE users SET role='MANAGER' WHERE user_id=2");
    for (const action of Object.keys(routes))
        await compare(
            action,
            interval,
            { Authorization: 'Bearer ' + token({ user_id: 2, store_id: 8, role: 'MANAGER' }) },
            { role: 'MANAGER' }
        );
    await admin.query("UPDATE users SET role='USER' WHERE user_id=2");
    await admin.query('DROP TABLE global_products,global_product_variants,global_finishings');
    await compare('maklun', interval);
    await reset();
    // Partial schema supported by PHP before variant/global/stock migrations.
    await admin.query(
        'DROP TABLE global_products,global_product_variants,global_finishings,product_variants,product_variant_components; ALTER TABLE products DROP track_stock; ALTER TABLE order_items DROP product_variant_id,DROP product_variant_data,DROP laser_product_id,DROP maklun_process;'
    );
    for (const action of ['report', 'all_detail_order', 'omset_item', 'product_used', 'maklun'])
        await compare(action, interval);
    await reset();
    console.log(
        `PASS: ${checks} PHP/Express Report comparisons; all 11 actions, Report model, variants/material joins, maklun global prices, schema fallback, roles and cross-store auth. Artifacts: ${directory}`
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
