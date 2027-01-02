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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-payments-integration-'));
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
        MGO_PAYMENT_TEST: '1',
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
    const sql = (await fs.readFile(path.join(fixtures, 'payments.sql'), 'utf8'))
        .replaceAll('{{TODAY}}', today)
        .replaceAll('{{PREVIOUS}}', previous.toISOString().slice(0, 10));
    const marker = {
        payments_updated_at: 2000000000,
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
        }
        await require('./fixtures/nativeAuth.cjs').seed(admin);
    }
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function phpCase(config, fixture = 'payments.php') {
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
        return { status: response.status, headers: response.headers, body: await response.json() };
    }
    let checks = 0;
    const tables = ['payment', 'projects', 'finance', 'income', 'expenditures', 'transfers'];
    function normalize(value, key = '') {
        if (Array.isArray(value)) return value.map((row) => normalize(row));
        if (value && typeof value === 'object')
            return Object.fromEntries(
                Object.entries(value).map(([name, entry]) => [name, normalize(entry, name)])
            );
        if (
            key === 'date' &&
            typeof value === 'string' &&
            /^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/.test(value)
        ) {
            if (Math.abs(Date.now() - Date.parse(value.replace(' ', 'T') + '+07:00')) < 120000)
                return '<now>';
        }
        return value;
    }
    async function state() {
        const result = {};
        for (const table of tables) {
            const [rows] = await admin.query('SELECT * FROM ' + table);
            result[table] = normalize(rows);
        }
        return result;
    }
    async function cache(root) {
        const result = {};
        for (const dir of ['dataset', 'orders'])
            for (const name of await fs.readdir(path.join(root, 'temp', dir)))
                result[dir + '/' + name] = JSON.parse(
                    await fs.readFile(path.join(root, 'temp', dir, name), 'utf8')
                );
        return result;
    }
    for (const id of [101, 102, 104, 105, 106, 107, 108]) {
        const actual = await request(
            `/api/orders/${id}/payments`,
            'GET',
            undefined,
            undefined,
            { order_id: id }
        ),
            expected = await phpCase({ handler: 'orderPayment', query: { order_id: id } });
        assert.equal(actual.status, expected.status);
        assert.deepEqual(normalize(actual.body), normalize(expected.body), 'Read ' + id);
        checks++;
    }
    const writes = [
        { order_id: 101, nominal: '0.10', payment_method: 'CASH' },
        { order_id: 101, nominal: '4999.99', payment_method: 'TF' },
        { order_id: 101, nominal: '5000.10', payment_method: 'CASH' },
        { order_id: 101, lunas_method: 'TF' },
        { order_id: 104, nominal: '5000.20', payment_method: 'CASH' },
        { order_id: 104, nominal: 10000.2, payment_method: 'TF' },
        { order_id: 104, nominal: '15000', payment_method: 'CASH' },
        { order_id: 104, lunas_method: 'CASH' },
        { order_id: 104, nominal: 0, payment_method: 'CASH' },
        { order_id: 104, nominal: -1, payment_method: 'CASH' },
        { order_id: 104, nominal: '1.234', payment_method: 'CASH' },
        { order_id: 104, nominal: '1e3', payment_method: 'TF' },
        { order_id: 104, nominal: ' 5000.20 ', payment_method: 'CASH' },
        { order_id: 104, nominal: [], payment_method: 'CASH' },
        { order_id: 104, nominal: '10000000000000', payment_method: 'TF' },
        { order_id: 105, lunas_method: 'CASH' },
        { order_id: 106, lunas_method: 'CASH' },
        { order_id: 106, nominal: 100, payment_method: 'TF' },
        { order_id: 107, lunas_method: 'TF' },
        { order_id: 107, nominal: '9999999999999.99', payment_method: 'CASH' },
        { order_id: 108, nominal: '5000.20', payment_method: 'CASH' },
        { order_id: 102, nominal: 100, payment_method: 'TF' },
        { order_id: 104, nominal: 100, payment_method: 'cash' },
        { order_id: 104, nominal: 500, payment_method: 'TF', lunas_method: null },
        { order_id: 104, nominal: 500, payment_method: 'TF', date: '2000-01-01', store_id: 14 },
        {},
    ];
    for (const body of writes) {
        await reset();
        const actual = await request('/api/payments', 'POST', body),
            actualState = await state(),
            actualCache = await cache(upload);
        if (actual.body.success) {
            const payment = actual.body.data.payment;
            assert(payment.payment_id);
            assert.equal(payment.order_id, Number(body.order_id));
            assert(
                Math.abs(Date.now() - Date.parse(payment.date.replace(' ', 'T') + '+07:00')) <
                    30000,
                'Payment time Jakarta'
            );
            assert.equal(actual.headers.get('x-mgo-store-id'), '8');
        }
        await reset();
        const expected = await phpCase({ handler: 'create', body });
        assert.equal(actual.status, expected.status, JSON.stringify(body));
        assert.deepEqual(
            normalize(actual.body),
            normalize(expected.body),
            'Create ' + JSON.stringify(body)
        );
        assert.deepEqual(actualState, await state(), 'Create DB ' + JSON.stringify(body));
        assert.deepEqual(actualCache, await cache(phpUpload), 'Cache ' + JSON.stringify(body));
        checks++;
    }
    const model = require('../src/models/Payment');
    const modelConnection = {
        query: (sql, values) => pool.query({ sql, dateStrings: true }, values),
    };
    const modelCases = [
        ['getPaymentById', [1]],
        ['getPaymentById', [999]],
        ['getPaymentByOrderId', [101]],
        ['getPaidByOrderId', [101]],
        ['getPaidByOrderId', [104]],
        ['deletePaymentById', [1]],
        ['deletePaymentById', [999]],
        ['deletePaymentByOrderId', [101]],
        ['updateLastStatusPayment', [101, 'LUNAS']],
        ['updateLastStatusPayment', [999, 'DP']],
        [
            'updatePayment',
            [
                {
                    payment_id: 1,
                    nominal: '5000.20',
                    payment_method: 'TF',
                    status: 'DP',
                    date: today + ' 10:00:00',
                },
            ],
        ],
        [
            'createPayment',
            [
                {
                    order_id: 104,
                    store_id: 8,
                    nominal: '5000.20',
                    payment_method: 'CASH',
                    status: 'DP',
                    date: today + ' 11:00:00',
                },
            ],
        ],
        [
            'addTfImage',
            [{ order_id: 101, store_id: 8, img: 'proof.png', date: today + ' 11:00:00' }],
        ],
    ];
    for (const [method, args] of modelCases) {
        await reset();
        const params = structuredClone(args),
            paramsForConnection = [...params, modelConnection],
            actual = { value: await model[method](...paramsForConnection) };
        if (method === 'createPayment') actual.payment_id = params[0].payment_id;
        const actualState = await state();
        await reset();
        const expected = await phpCase({ mode: 'model', method, args });
        assert.deepEqual(normalize(actual), normalize(expected), method);
        assert.deepEqual(actualState, await state(), method + ' DB');
        checks++;
    }
    async function refreshScenario(name, date, setup, store = 8, repeat = 1) {
        const refresh = require('../src/controllers/FinanceRefreshController').refreshFinance;
        const financeConnection = {
            query: (sql, values) => pool.query({ sql, dateStrings: true }, values),
        };
        const finance = require('../src/models/Finance');
        await reset();
        if (setup) await admin.query(setup);
        let actual;
        for (let i = 0; i < repeat; i++)
            actual = await refresh(finance, store, date, financeConnection);
        const actualState = await state();
        await reset();
        if (setup) await admin.query(setup);
        let expected;
        for (let i = 0; i < repeat; i++) expected = await phpCase({ mode: 'refresh', store, date });
        assert.deepEqual(actual, expected, name);
        assert.deepEqual(actualState, await state(), name + ' DB');
        checks++;
    }
    const csv = `INSERT INTO payment(order_id,store_id,nominal,payment_method,status,date) VALUES ('101,103',14,1000.20,'TF','DP','${today} 12:00:00'),('101,102,999',8,100.01,'CASH','DP','${today} 12:01:00'),('101,',8,400.20,'TF','DP','${today} 12:02:00'),('999',8,800,'TF','DP','${today} 12:03:00')`;
    await refreshScenario('legacy CSV mixed stores', today, csv);
    await refreshScenario('legacy CSV destination store', today, csv, 14);
    await refreshScenario('repeat refresh does not duplicate automatic balance', today, csv, 8, 2);
    await refreshScenario(
        'existing daily row and automatic income',
        today,
        `INSERT INTO finance(store_id,omset_offline,omset_online,saldo,transfer,expenditure,date) VALUES(8,1,1,1,1,1,'${today}');INSERT INTO income(store_id,information,nominal,date) VALUES(8,'INPUT SALDO OTOMATIS ${today}',999,'${today} 00:00:00')`
    );
    await refreshScenario(
        'negative previous balance',
        today,
        `UPDATE finance SET saldo=-25000.75 WHERE store_id=8`
    );
    await refreshScenario('no previous balance', today, 'DELETE FROM finance');
    await refreshScenario(
        'January boundary',
        '2030-01-01',
        "INSERT INTO finance(store_id,saldo,date) VALUES(8,1000.25,'2029-12-31');INSERT INTO income(store_id,information,nominal,date) VALUES(8,'LAIN',200,'2030-01-01 12:00:00')"
    );
    await refreshScenario(
        'leap day',
        '2028-03-01',
        "INSERT INTO finance(store_id,saldo,date) VALUES(8,1000.25,'2028-02-29')"
    );
    await reset();
    const beforeScope = await state();
    assert.equal(
        (await request('/api/payments', 'POST', { order_id: 103, lunas_method: 'CASH' })).status,
        404
    );
    assert.equal(
        (await request('/api/orders/103/payments', 'GET', undefined, undefined, { order_id: 103 })).status,
        404
    );
    assert.deepEqual(await state(), beforeScope);
    assert.equal(
        (await request('/api/payments', 'POST', { order_id: 104, lunas_method: 'CASH' }, {})).status,
        401
    );
    assert.equal(
        (await request('/api/orders/104/payments', 'GET', undefined, {}, { order_id: 104 })).status,
        401
    );
    const userAuth = {
        Authorization: 'Bearer ' + token({ user_id: 2, store_id: 8, role: 'USER' }),
    };
    assert(
        (
            await request(
                'create_payment',
                { order_id: 104, nominal: '100.20', payment_method: 'CASH' },
                userAuth
            )
        ).body.success
    );
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal(
        (
            await request(
                'order_payment',
                undefined,
                { Cookie: 'PHPSESSID=' + sid },
                { order_id: 104 }
            )
        ).status,
        401
    );
    await admin.query('UPDATE users SET store_id=14 WHERE user_id=1');
    assert.equal(
        (await request('/api/payments', 'POST', { order_id: 104, lunas_method: 'CASH' })).status,
        401
    );
    await reset();
    for (const [table, timing] of [
        ['payment', 'BEFORE INSERT'],
        ['finance', 'BEFORE INSERT'],
        ['projects', 'BEFORE UPDATE'],
    ]) {
        await reset();
        const before = await state(),
            cacheBefore = await cache(upload);
        await admin.query(
            `CREATE TRIGGER reject_payment_write ${timing} ON ${table} FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test rollback'`
        );
        const failed = await request('/api/payments', 'POST', {
            order_id: 104,
            nominal: '5000.20',
            payment_method: 'CASH',
        });
        assert.equal(failed.status, 500, table);
        assert.equal(failed.body.success, false);
        assert.deepEqual(await state(), before, table + ' rollback');
        assert.deepEqual(await cache(upload), cacheBefore, table + ' cache');
    }
    await reset();
    const concurrent = await Promise.all(
        [0, 1].map(() => request('/api/payments', 'POST', { order_id: 104, lunas_method: 'CASH' }))
    );
    assert.equal(concurrent.filter((row) => row.body.success).length, 1);
    assert.equal(concurrent.filter((row) => row.body.message === 'Sudah Lunas').length, 1);
    assert.equal(
        (await admin.query("SELECT COUNT(*) AS total FROM payment WHERE order_id='104'"))[0][0]
            .total,
        1
    );
    const full = await request('/api/orders/104/payments', 'GET', undefined, undefined, {
        order_id: 104,
    });
    assert.equal(full.body.data.paid, '10000.20');
    assert.equal(full.body.data.is_lunas, true);
    const [balanceRows] = await admin.query('SELECT * FROM finance WHERE store_id=8');
    assert.equal(balanceRows.length, 2);
    await reset();
    const form = new FormData();
    form.set('order_id', '104');
    form.set('nominal', '5000.20');
    form.set('payment_method', 'CASH');
    const multipart = await fetch(base + '/api/payments', {
        method: 'POST',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
        },
        body: form,
    });
    assert.equal((await multipart.json()).success, true);
    const encoded = await fetch(base + '/api/payments', {
        method: 'POST',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'order_id=104&lunas_method=TF',
    });
    assert.equal((await encoded.json()).success, true);
    assert.deepEqual(await phpCase({ mode: 'obsolete' }), { update: false, delete: false });
    assert.equal(
        (await request('/api/payments/1', 'PUT', { order_id: 101, payment_id: 1 })).status,
        404
    );
    assert.equal(
        (await request('/api/payments/1', 'DELETE', { order_id: 101, payment_id: 1 })).status,
        404
    );
    assert.deepEqual(Object.keys(require('../src/routes/PaymentRoutes')).sort(), [
        'create_payment',
        'order_payment',
    ]);
    await reset();
    await admin.query(csv);
    const legacyRead = await request('/api/orders/101/payments', 'GET', undefined, undefined, {
            order_id: 101,
        }),
        legacyExpected = await phpCase({ handler: 'orderPayment', query: { order_id: 101 } });
    assert.deepEqual(normalize(legacyRead.body), normalize(legacyExpected.body));
    checks++;
    await reset();
    await admin.query('UPDATE orders SET total=NULL WHERE order_id=104');
    const invalidTotal = await request('/api/payments', 'POST', {
            order_id: 104,
            nominal: '5000.20',
            payment_method: 'CASH',
        }),
        invalidExpected = await phpCase({
            handler: 'create',
            body: { order_id: 104, nominal: '5000.20', payment_method: 'CASH' },
        });
    assert.deepEqual(invalidTotal.body, invalidExpected.body);
    checks++;
    await reset();
    const beforeInvalidMethod = await state();
    assert.equal(
        (
            await request('/api/payments', 'POST', {
                order_id: 104,
                nominal: 500,
                payment_method: '<script>',
            })
        ).body.success,
        false
    );
    assert.deepEqual(await state(), beforeInvalidMethod);
    // Kerusakan cache setelah commit tidak boleh membuat klien mengulang pembayaran.
    const cacheFile = path.join(upload, 'temp/dataset/store_8.json'),
        cacheBackup = path.join(directory, 'cache-backup.json'),
        blocked = path.join(directory, 'blocked-cache');
    await fs.rename(cacheFile, cacheBackup);
    await fs.mkdir(cacheFile);
    const cached = await request('/api/payments', 'POST', {
        order_id: 104,
        nominal: '5000.20',
        payment_method: 'CASH',
    });
    assert.equal(cached.body.success, true);
    assert(cached.body.message.includes('cache'));
    assert(cached.body.data.payment.payment_id);
    assert.equal(
        (await admin.query("SELECT COUNT(*) AS total FROM payment WHERE order_id='104'"))[0][0]
            .total,
        1
    );
    await fs.rename(cacheFile, blocked);
    await fs.rename(cacheBackup, cacheFile);
    console.log(
        `PASS: ${checks} PHP/Express Payment comparisons; active actions, all model methods, Finance refresh, decimal values, DB/cache, rollback, auth and concurrent settlement. Artifacts: ${directory}`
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
