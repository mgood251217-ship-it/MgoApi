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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-settings-integration-'));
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
        MGO_SETTING_TEST: '1',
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
    const sql = await fs.readFile(path.join(fixtures, 'settings.sql'), 'utf8');
    const marker = {
        users_updated_at: 2000000000,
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
            await fs.writeFile(
                path.join(root, 'temp/dataset/store_8.json'),
                JSON.stringify(marker)
            );
        }
        await require('./fixtures/nativeAuth.cjs').seed(admin);
    }
    const versionFile = path.join(directory, 'version.json');
    process.env.APP_VERSION_FILE = versionFile;
    process.env.MGO_TEST_VERSION_FILE = versionFile;
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function phpCase(config, fixture = 'settings.php') {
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
    async function request(action, body, auth = { Cookie: credentials.header }) {
        const response = await fetch(base + '/api/?action=' + action, {
            method: body ? 'POST' : 'GET',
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
    async function state() {
        const [rows] = await admin.query('SELECT * FROM user_setting ORDER BY user_id');
        return rows;
    }
    async function cache() {
        return JSON.parse(await fs.readFile(path.join(upload, 'temp/dataset/store_8.json')));
    }
    for (const exists of [true, false]) {
        for (const body of [
            {},
            ...[
                1,
                0,
                '1',
                '0',
                true,
                false,
                null,
                {},
                [],
                [1],
                '1.0',
                '01',
                '+1',
                '1e0',
                '0x1',
                'wrong',
                '',
                2,
            ].map((mode) => ({ mode, user_id: 2 })),
        ]) {
            await reset();
            if (!exists) await admin.query('DELETE FROM user_setting WHERE user_id=1');
            const actual = await request('theme', body),
                actualState = await state();
            assert.deepEqual(await cache(), marker, 'Theme does not change dataset');
            await reset();
            if (!exists) await admin.query('DELETE FROM user_setting WHERE user_id=1');
            const expected = await phpCase({ handler: 'changeTheme', body });
            assert.equal(actual.status, expected.status);
            assert.deepEqual(
                actual.body,
                expected.body,
                'mode=' + JSON.stringify(body) + ' existing=' + exists
            );
            assert.deepEqual(actualState, await state(), 'Theme DB');
            assert.equal(actual.headers.get('x-mgo-store-id'), '8');
            assert.equal(actual.headers.get('x-mgo-notifications-version'), '123');
            checks++;
        }
    }
    await reset();
    const originalVersion = await fs.readFile(
        path.join(process.env.MGO_PHP_SOURCE, 'controllers/version.json'),
        'utf8'
    );
    assert.deepEqual(
        JSON.parse(await fs.readFile(path.join(repo, 'src/controllers/version.json'), 'utf8')),
        JSON.parse(originalVersion),
        'Bundled metadata matches PHP'
    );
    const versions = [
        originalVersion,
        JSON.stringify({
            version: '9.8.7',
            download_url_linux: 'https://example.test/app.deb',
            release_notes: ['TEKSTIL'],
        }),
        '[1]',
        '{}',
        '[]',
        'null',
        'false',
        '0',
        '""',
        '"0"',
        '{invalid',
        '',
    ];
    for (const content of [undefined, ...versions]) {
        if (content === undefined)
            await fs.unlink(versionFile).catch((e) => {
                if (e.code !== 'ENOENT') throw e;
            });
        else await fs.writeFile(versionFile, content);
        const actual = await request('app_version', undefined, {}),
            expected = await phpCase({ handler: 'appVersion' });
        assert.equal(actual.status, expected.status);
        assert.deepEqual(actual.body, expected.body, 'Version ' + content);
        assert.equal(actual.headers.get('x-mgo-store-id'), null);
        checks++;
    }
    // Metode lama tanpa route juga dibandingkan langsung dengan controller/model PHP.
    const controller = require('../src/controllers/SettingController');
    const model = require('../src/models/Setting');
    function internal(handler, body) {
        return new Promise((resolve, reject) => {
            const response = {
                headersSent: false,
                code: 200,
                set() {
                    return this;
                },
                status(code) {
                    this.code = code;
                    return this;
                },
                json(body) {
                    resolve({ status: this.code, body });
                    return this;
                },
            };
            controller[handler]({ user: { user_id: 1, store_id: 8 }, body }, response, reject);
        });
    }
    for (const exists of [true, false]) {
        for (const [handler, body] of [
            ['limit', { limit: '12.9pcs' }],
            ['limit', {}],
            ['updatePreviewPrint', {}],
        ]) {
            await reset();
            if (!exists) await admin.query('DELETE FROM user_setting WHERE user_id=1');
            const actual = await internal(handler, body),
                actualState = await state();
            await reset();
            if (!exists) await admin.query('DELETE FROM user_setting WHERE user_id=1');
            const expected = await phpCase({ handler, body });
            assert.deepEqual(actual, expected, handler);
            assert.deepEqual(actualState, await state(), handler + ' DB');
            checks++;
        }
    }
    const modelCases = [
        ['getUserSettingByUserId', [1]],
        ['getUserSettingByUserId', [999]],
        ['cekUserSetting', [1]],
        ['cekUserSetting', [999]],
        ['getOneValue', [1, 'mode']],
        ['getOneValue', [999, 'mode']],
        ['getOneValue', [1, 'password']],
        ['updateOneValue', [1, 'mode', 0]],
        ['updateOneValue', [999, 'mode', 1]],
        ['updateOneValue', [1, 'password', 1]],
        ['updateOneValue', [1, 'customer_limit', '15.9pcs']],
        ['create', [{ user_id: 3, mode: 1, preview_print: 0, customer_limit: 7 }]],
        ['create', [{ user_id: 3 }]],
    ];
    for (const [method, args] of modelCases) {
        await reset();
        const actual = await model[method](...args),
            actualState = await state();
        await reset();
        const expected = await phpCase({ mode: 'model', method, args });
        assert.deepEqual(actual, expected.value, method);
        assert.deepEqual(actualState, await state(), method + ' DB');
        checks++;
    }
    await reset();
    assert.equal((await request('theme', { mode: 1 }, {})).status, 401);
    const userAuth = {
        Authorization: 'Bearer ' + token({ user_id: 2, store_id: 8, role: 'USER' }),
    };
    assert.equal((await request('theme', { mode: 1, user_id: 1 }, userAuth)).body.success, true);
    const [[untouched]] = await admin.query('SELECT mode FROM user_setting WHERE user_id=1');
    assert.equal(untouched.mode, 0);
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal((await request('theme', { mode: 1 }, { Cookie: 'PHPSESSID=' + sid })).status, 401);
    await admin.query('UPDATE users SET store_id=14 WHERE user_id=1');
    assert.equal((await request('theme', { mode: 1 })).status, 401);
    await reset();
    const form = new FormData();
    form.set('mode', '1');
    form.set('user_id', '2');
    const posted = await fetch(base + '/api/?action=theme', {
        method: 'POST',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
        },
        body: form,
    });
    assert((await posted.json()).success);
    const encoded = await fetch(base + '/api/?action=theme', {
        method: 'POST',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'mode=0&user_id=2',
    });
    assert((await encoded.json()).success);
    assert.deepEqual(await cache(), marker);
    assert.deepEqual(await phpCase({ mode: 'obsolete' }), { implemented: false });
    for (const action of ['test', 'limit', 'update_preview_print'])
        assert.equal((await request(action, action === 'test' ? undefined : {})).status, 404);
    assert.deepEqual(Object.keys(require('../src/routes/SettingRoutes')).sort(), [
        'app_version',
        'theme',
    ]);
    console.log(
        `PASS: ${checks} PHP/Express Setting comparisons; theme, public version metadata, all model methods, legacy helpers, DB/cache, PHP cookies/session, JWT and form-data. Artifacts: ${directory}`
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
