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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-finance-integration-'));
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
        MGO_FINANCE_TEST: '1',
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
        (await fs.readFile(path.join(fixtures, 'finance.sql'), 'utf8'))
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
    async function phpCase(config, fixture = 'finance.php') {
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
    const tables = ['finance', 'income', 'expenditures', 'transfers', 'payment'];
    function normalize(value, key = '') {
        if (Array.isArray(value)) return value.map((row) => normalize(row));
        if (value && typeof value === 'object')
            return Object.fromEntries(
                Object.entries(value).map(([name, entry]) => [name, normalize(entry, name)])
            );
        if (typeof value === 'string') {
            if (
                key === 'date' &&
                /^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/.test(value) &&
                Math.abs(Date.now() - Date.parse(value.replace(' ', 'T') + '+07:00')) < 120000
            )
                return '<now>';
            return value
                .split(upload)
                .join('<upload>')
                .split(phpUpload)
                .join('<upload>')
                .replace(/\\/g, '/')
                .replace(/img_[a-f0-9.]+\.(jpg|jpeg|png|gif)/g, '<generated>.$1');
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
        for (const name of await fs.readdir(path.join(root, 'temp/dataset')))
            result[name] = JSON.parse(await fs.readFile(path.join(root, 'temp/dataset', name)));
        return result;
    }
    for (const [endpoint, handler, query] of [
        ['/api/finance', 'finance', {}],
        [
            '/api/finance',
            'finance',
            { start_date: previous.toISOString().slice(0, 10), end_date: today },
        ],
        ['/api/finance', 'finance', { start_date: '2000-01-01', end_date: '2000-01-02' }],
        ['/api/finance/expenditure-categories', 'expenditureCategories', {}],
    ]) {
        const actual = await request(endpoint, 'GET', undefined, undefined, query),
            expected = await phpCase({ handler, query });
        assert.equal(actual.status, expected.status);
        assert.deepEqual(normalize(actual.body), normalize(expected.body), endpoint);
        checks++;
    }
    const writes = [
        ...['5000.20', '0', '-250.20', null, '1.234', 'wrong'].map((nominal) => [
            'create_income',
            'createIncome',
            { information: ' tambahan biaya ', nominal, date: today },
        ]),
        ...[0, 1, 2, 999].map((expenditure_category_id) => [
            'create_expenditure',
            'createExpenditure',
            {
                information: ' biaya percobaan ',
                nominal: '1200.20',
                date: today,
                expenditure_category_id,
            },
        ]),
        [
            'create_expenditure',
            'createExpenditure',
            { information: 'INVALID', nominal: '1.234', date: today, expenditure_category_id: 0 },
        ],
        ['sync_finance', 'syncFinanceInterval', { start_date: today, end_date: today }],
        [
            'sync_finance',
            'syncFinanceInterval',
            { start_date: '2028-02-28', end_date: '2028-03-02' },
        ],
        [
            'sync_finance',
            'syncFinanceInterval',
            { start_date: '2030-01-03', end_date: '2030-01-01' },
        ],
        ['create_tf', 'createTf', { order_id: 101 }],
        ...[1, 3, 4].map((transfer_id) => ['delete_tf', 'deleteTf', { transfer_id }]),
    ];
    for (const [action, handler, body] of writes) {
        await reset();
        const method =
            action === 'create_income' || action === 'create_expenditure' || action === 'create_tf'
                ? 'POST'
                : action === 'delete_tf'
                  ? 'DELETE'
                  : 'POST';
        const endpoint =
            action === 'create_income'
                ? '/api/income'
                : action === 'create_expenditure'
                  ? '/api/expenditures'
                  : action === 'create_tf'
                    ? '/api/transfers'
                    : action === 'delete_tf'
                      ? `/api/transfers/${body.transfer_id}`
                      : action === 'sync_finance'
                        ? '/api/finance/sync'
                        : '/api/finance';
        const actual = await request(endpoint, method, body),
            actualState = await state(),
            actualCache = await cache(upload);
        if (action === 'delete_tf' && body.transfer_id === 1)
            await assert.rejects(
                fs.stat(
                    path.join(upload, 'image/buktitf/CABANG', ...today.split('-'), 'existing.png')
                ),
                { code: 'ENOENT' }
            );
        if (action === 'delete_tf' && body.transfer_id === 3)
            await assert.rejects(fs.stat(path.join(upload, 'image/buktitf/CABANG/legacy.jpg')), {
                code: 'ENOENT',
            });
        await reset();
        const expected = await phpCase({ handler, body });
        // Respons sukses Express tidak lagi membocorkan path absolut bukti transfer.
        if (action === 'delete_tf' && actual.body.success) {
            assert.deepEqual(actual.body.data, []);
            expected.body.data = [];
        }
        assert.equal(actual.status, expected.status, action);
        assert.deepEqual(
            normalize(actual.body),
            normalize(expected.body),
            action + JSON.stringify(body)
        );
        assert.deepEqual(actualState, await state(), action + ' DB');
        assert.deepEqual(actualCache, await cache(phpUpload), action + ' cache');
        checks++;
    }
    const model = require('../src/models/Finance');
    const modelConnection = {
        query: (sql, values) => pool.query({ sql, dateStrings: true }, values),
    };
    const modelCases = [
        ['getExpenditureCategories', 'getExpenditureCategories', []],
        ['getTfById', 'getTfById', [1]],
        ['getTfById', 'getTfById', [999]],
        ['deleteTf', 'deleteTf', [999]],
        [
            'getFinanceByIntervalDate',
            'getFinanceByIntervalDate',
            [8, previous.toISOString().slice(0, 10), today],
        ],
        ['getExpenditureByIntervalDate', 'getExpenditureByIntervalDate', [8, today, today]],
        ['getIncomeByIntervalDate', 'getIncomeByIntervalDate', [8, today, today]],
        ['getExpenditureById', 'getExpenditureById', [1]],
        ['getExpenditureById', 'getExpenditureById', [999]],
        [
            'createTf',
            'create_tf',
            [{ store_id: 8, order_id: 101, pictureName: 'test.png', date: today + ' 12:00:00' }],
        ],
        [
            'createIncome',
            'createIncome',
            [{ store_id: 8, information: 'MODEL', nominal: '100.20', date: today }],
        ],
        [
            'createExpenditure',
            'createExpenditure',
            [
                {
                    store_id: 8,
                    information: 'MODEL',
                    nominal: '100.20',
                    date: today,
                    img: 'proof.png',
                    expenditure_category_id: 1,
                },
            ],
        ],
        [
            'updateIncome',
            'updateIncome',
            [{ income_id: 1, nominal: '100.20', information: 'UBAH' }],
        ],
        [
            'updateExpenditure',
            'updateExpenditure',
            [{ expenditure_id: 1, nominal: '100.20', information: 'UBAH' }],
        ],
        ['deleteIncome', 'deleteIncome', [1, 8]],
        ['deleteIncome', 'deleteIncome', [999, 8]],
        ['deleteExpenditure', 'deleteExpenditure', [1, 8]],
    ];
    for (const [nodeMethod, method, args] of modelCases) {
        await reset();
        const actual = { value: await model[nodeMethod](...args, modelConnection) },
            actualState = await state();
        await reset();
        const expected = await phpCase({ mode: 'model', method, args });
        assert.deepEqual(normalize(actual), normalize(expected), method);
        assert.deepEqual(actualState, await state(), method + ' DB');
        checks++;
    }
    await reset();
    const phpPort = await freePort(),
        phpBase = 'http://127.0.0.1:' + phpPort;
    phpServer = spawn(
        php,
        [
            '-d',
            'upload_max_filesize=8M',
            '-d',
            'post_max_size=10M',
            '-S',
            '127.0.0.1:' + phpPort,
            path.join(fixtures, 'finance.php'),
        ],
        { windowsHide: true, stdio: 'ignore', env: { ...process.env, MGO_CASE: '{}' } }
    );
    for (let i = 0; i < 100; i++) {
        try {
            const ready = await fetch(phpBase, {
                headers: {
                    Origin: 'http://localhost:5173',
                    Connection: 'close',
                },
                signal: AbortSignal.timeout(300),
            });
            await ready.text();
            break;
        } catch {
            if (phpServer.exitCode !== null) throw Error('PHP HTTP fixture failed');
            await sleep(50);
        }
    }
    async function uploadTo(
        backend,
        endpoint,
        action,
        handler,
        body,
        buffer,
        filename = 'photo.png',
        name = 'CABANG'
    ) {
        const form = new FormData();
        for (const [key, value] of Object.entries(body)) form.set(key, String(value));
        form.set('picture', new Blob([buffer], { type: 'image/png' }), filename);
        const url =
            backend === 'node'
                ? base + endpoint
                : phpBase + '/?' + new URLSearchParams({ handler, name });
        const auth =
            name === 'CABANG'
                ? { Cookie: credentials.header }
                : {
                      Authorization:
                          'Bearer ' +
                          token({ user_id: 1, store_id: 8, role: 'ADMIN', store_name: name }),
                  };
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                Origin: 'http://localhost:5173',
                ...auth,
                Connection: 'close',
            },
            body: form,
            signal: AbortSignal.timeout(15000),
        });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : null };
    }
    for (const [endpoint, action, handler, body, name] of [
        [
            '/api/expenditures',
            'create_expenditure',
            'createExpenditure',
            {
                information: 'DENGAN BUKTI',
                nominal: '500.20',
                date: today,
                expenditure_category_id: 1,
            },
            'CABANG',
        ],
        ['/api/transfers', 'create_tf', 'createTf', { order_id: 101 }, 'CABANG'],
        [
            '/api/expenditures',
            'create_expenditure',
            'createExpenditure',
            { information: 'TOKO UNICODE', nominal: 100, date: today },
            'CAFÉ / KOTA',
        ],
    ]) {
        await reset();
        const actual = await uploadTo('node', endpoint, action, handler, body, image, 'photo.png', name),
            actualState = await state(),
            actualCache = await cache(upload);
        const table = action === 'create_tf' ? 'transfers' : 'expenditures';
        const [[row]] = await admin.query(
            'SELECT * FROM ' +
                table +
                ' ORDER BY ' +
                (table === 'transfers' ? 'transfer_id' : 'expenditure_id') +
                ' DESC LIMIT 1'
        );
        const folderName = require('../src/utils/financeFiles').storeFolder(name),
            kind = action === 'create_tf' ? 'buktitf' : 'bukti';
        const metadata = await require('sharp')(
            path.join(upload, 'image', kind, folderName, ...today.split('-'), row.img)
        ).metadata();
        assert.equal(metadata.format, 'png');
        assert.equal(metadata.width, 24);
        await reset();
        const expected = await uploadTo('php', endpoint, action, handler, body, image, 'photo.png', name);
        assert.deepEqual(normalize(actual), normalize(expected), action + ' upload');
        assert.deepEqual(actualState, await state(), action + ' upload DB');
        assert.deepEqual(actualCache, await cache(phpUpload), action + ' upload cache');
        checks++;
    }
    for (const [buffer, filename] of [
        [Buffer.from('invalid'), 'photo.png'],
        [image, 'photo.txt'],
        [image, 'photo.jpg'],
        [Buffer.alloc(2 * 1024 * 1024 + 1), 'large.png'],
    ]) {
        const body = { information: 'BAD IMAGE', nominal: 100, date: today };
        await reset();
        const actual = await uploadTo(
                'node',
                '/api/expenditures',
                'create_expenditure',
                'createExpenditure',
                body,
                buffer,
                filename
            ),
            before = await state();
        await reset();
        const expected = await uploadTo(
            'php',
            '/api/expenditures',
            'create_expenditure',
            'createExpenditure',
            body,
            buffer,
            filename
        );
        assert.deepEqual(actual, expected, filename);
        assert.deepEqual(before, await state(), filename + ' unchanged');
        checks++;
    }
    // Bukti transfer invalid pada PHP lama bisa menghasilkan baris tanpa nama gambar; Express menolaknya.
    await reset();
    const beforeBadTransfer = await state();
    assert.equal(
        (await uploadTo('node', '/api/transfers', 'create_tf', 'createTf', { order_id: 101 }, Buffer.from('invalid')))
            .body.success,
        false
    );
    assert.deepEqual(await state(), beforeBadTransfer);
    const beforeScope = await state();
    assert.equal((await request('/api/transfers/2', 'DELETE', { transfer_id: 2 })).status, 404);
    assert.deepEqual(await state(), beforeScope);
    assert.equal((await request('/api/finance', 'GET', undefined, {}, {})).status, 401);
    const userAuth = {
        Authorization: 'Bearer ' + token({ user_id: 2, store_id: 8, role: 'USER' }),
    };
    for (const [endpoint, method] of [
        ['/api/finance', 'GET'],
        ['/api/finance/expenditure-categories', 'GET'],
    ])
        assert.equal((await request(endpoint, method, undefined, userAuth)).status, 403);
    for (const [endpoint, method] of [
        ['/api/income', 'POST'],
        ['/api/expenditures', 'POST'],
        ['/api/transfers', 'POST'],
        ['/api/finance/sync', 'POST'],
    ])
        assert.equal((await request(endpoint, method, { date: today }, userAuth)).status, 403);
    assert.equal(
        (await request('/api/transfers/4', 'DELETE', { transfer_id: 4 }, userAuth)).body.success,
        true
    );
    const manager = {
        Authorization:
            'Bearer ' + token({ user_id: 3, store_id: 14, role: 'ADMIN', store_name: 'LAIN' }),
    };
    assert.equal((await request('/api/finance', 'GET', undefined, manager)).status, 200);
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal((await request('/api/finance', 'GET', undefined, { Cookie: 'PHPSESSID=' + sid })).status, 401);
    await admin.query('UPDATE users SET store_id=14 WHERE user_id=1');
    assert.equal((await request('/api/finance', 'GET')).status, 401);
    await reset();
    const beforeRollback = await state(),
        cacheBefore = await cache(upload);
    await admin.query(
        "CREATE TRIGGER fail_recap BEFORE UPDATE ON finance FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test rollback'"
    );
    const failed = await request('/api/income', 'POST', {
        information: 'ROLLBACK',
        nominal: '100.20',
        date: today,
    });
    assert.equal(failed.status, 500);
    assert.deepEqual(await state(), beforeRollback);
    assert.deepEqual(await cache(upload), cacheBefore);
    await reset();
    const beforeFiles = await fs.readdir(
            path.join(upload, 'image/bukti/CABANG', ...today.split('-'))
        ),
        beforeUpload = await state();
    await admin.query(
        "CREATE TRIGGER fail_expenditure BEFORE INSERT ON expenditures FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test rollback'"
    );
    assert.equal(
        (
            await uploadTo(
                'node',
                '/api/expenditures',
                'create_expenditure',
                'createExpenditure',
                { information: 'ROLLBACK', nominal: 100, date: today },
                image
            )
        ).status,
        500
    );
    assert.deepEqual(await state(), beforeUpload);
    assert.deepEqual(
        await fs.readdir(path.join(upload, 'image/bukti/CABANG', ...today.split('-'))),
        beforeFiles
    );
    await reset();
    const sentinel = path.join(upload, 'image/sentinel.png');
    await fs.writeFile(sentinel, image);
    await admin.query("UPDATE transfers SET img='../sentinel.png' WHERE transfer_id=1");
    assert.equal((await request('/api/transfers/1', 'DELETE', { transfer_id: 1 })).body.success, false);
    assert.deepEqual(await fs.readFile(sentinel), image);
    await reset();
    const outside = path.join(directory, 'outside');
    await fs.mkdir(outside);
    await fs.symlink(outside, path.join(upload, 'image/bukti/ESCAPE'), 'junction');
    const beforeSymlink = await state();
    assert.equal(
        (
            await uploadTo(
                'node',
                '/api/expenditures',
                'create_expenditure',
                'createExpenditure',
                { information: 'ESCAPE', nominal: 100, date: today },
                image,
                'photo.png',
                'ESCAPE'
            )
        ).body.success,
        false
    );
    assert.deepEqual(await state(), beforeSymlink);
    assert.deepEqual(await fs.readdir(outside), []);
    assert.deepEqual(await phpCase({ mode: 'obsolete' }), [false, false, false, false]);
    for (const [endpoint, method] of [
        ['/api/income/1', 'PUT'],
        ['/api/income/1', 'DELETE'],
        ['/api/expenditures/1', 'PUT'],
        ['/api/expenditures/1', 'DELETE'],
    ])
        assert.equal((await request(endpoint, method, {})).status, 404);
    assert.deepEqual(
        Object.keys(require('../src/routes/FinanceRoutes')).sort(),
        [
            'finance',
            'expenditure_categories',
            'create_income',
            'create_expenditure',
            'create_tf',
            'delete_tf',
            'sync_finance',
        ].sort()
    );
    await reset();
    const beforeSync = await state();
    await admin.query(
        "CREATE TRIGGER fail_sync BEFORE INSERT ON finance FOR EACH ROW BEGIN IF NEW.date='2028-03-01' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test sync rollback'; END IF; END"
    );
    assert.equal(
        (await request('/api/finance/sync', 'POST', { start_date: '2028-02-28', end_date: '2028-03-02' }))
            .status,
        500
    );
    assert.deepEqual(await state(), beforeSync, 'All days rollback together');
    await reset();
    const concurrent = await Promise.all(
        [
            ['A', '100.20'],
            ['B', '200.30'],
        ].map(([name, nominal]) =>
            request('/api/income', 'POST', { information: 'CONCURRENT ' + name, nominal, date: today })
        )
    );
    assert(concurrent.every((row) => row.body.success));
    assert.equal(
        (await admin.query('SELECT saldo FROM finance WHERE store_id=8 AND date=?', [today]))[0][0]
            .saldo,
        '21430.55'
    );
    assert.equal(
        (
            await admin.query(
                'SELECT COUNT(*) AS total FROM income WHERE store_id=8 AND information=?',
                ['INPUT SALDO OTOMATIS ' + today]
            )
        )[0][0].total,
        1
    );
    await reset();
    const cacheFile = path.join(upload, 'temp/dataset/store_8.json'),
        cacheBackup = path.join(directory, 'cache-backup.json'),
        blocked = path.join(directory, 'blocked-cache');
    await fs.rename(cacheFile, cacheBackup);
    await fs.mkdir(cacheFile);
    const cached = await request('/api/income', 'POST', {
        information: 'CACHE SUCCESS',
        nominal: '100.20',
        date: today,
    });
    assert.equal(cached.body.success, true);
    assert(cached.body.message.includes('cache'));
    assert.equal(
        (
            await admin.query(
                "SELECT COUNT(*) AS total FROM income WHERE information='CACHE SUCCESS'"
            )
        )[0][0].total,
        1
    );
    await fs.rename(cacheFile, blocked);
    await fs.rename(cacheBackup, cacheFile);
    console.log(
        `PASS: ${checks} PHP/Express Finance comparisons; all 7 active actions, model methods, dated uploads, categories, sync, schema fallback, DB/cache, permissions and rollback. Artifacts: ${directory}`
    );
})()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (phpServer && phpServer.exitCode === null) phpServer.kill();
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
