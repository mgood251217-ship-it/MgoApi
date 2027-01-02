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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-failure-integration-'));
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
        MGO_FAILURE_TEST: '1',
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
        (await fs.readFile(path.join(fixtures, 'reports.sql'), 'utf8')) +
        '\n' +
        (await fs.readFile(path.join(fixtures, 'failures.sql'), 'utf8'))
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
    async function phpCase(config, fixture = 'failures.php') {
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
    async function state() {
        const result = {};
        for (const table of ['failure', 'failure_reasons', 'products', 'finishings'])
            result[table] = (await admin.query('SELECT * FROM ' + table))[0];
        return result;
    }
    const create = {
        user_id: 1,
        product_id: 1,
        quantity: 2,
        machine_id: 1,
        date: today,
        panjang: 1,
        lebar: 2,
        finishing: '101',
        failure_reason_ids: [1],
        failure_design: ['TYPO'],
        failure_cause: ['KESALAHAN MANUAL'],
        failure_cause_other: 'TAMBAHAN',
    };
    const cases = [
        ['/api/failures', 'GET', 'index', null],
        ['/api/failures/reasons', 'GET', 'reasons', null],
        ['/api/failures', 'POST', 'create', create],
        [
            '/api/failures',
            'POST',
            'create',
            {
                ...create,
                product_id: 10,
                product_variant_id: 1,
                size: 'XL',
                panjang: 0,
                lebar: 0,
                finishing: '102',
            },
        ],
        ['/api/failures', 'POST', 'create', { ...create, product_variant_id: 999 }],
        ['/api/failures', 'POST', 'create', { ...create, quantity: 99999 }],
        ['/api/failures/1/info', 'PUT', 'updateInfo', { failure_id: 1, info: ' INFO BARU ' }],
        ['/api/failures/1', 'DELETE', 'delete', { failure_id: 1 }],
    ];
    for (const [endpoint, method, handler, body] of cases) {
        await reset();
        const actual = await request(endpoint, method, body),
            after = await state();
        await reset();
        const expected = await phpCase({ handler, body: body || {} }),
            source = await state();
        assert.equal(actual.status, expected.status, endpoint);
        assert.deepEqual(actual.body, expected.body, endpoint);
        assert.deepEqual(after, source, endpoint + ' database');
        checks++;
    }
    await reset();
    await request('/api/failures/2/info', 'PUT', { failure_id: 2, info: 'TIDAK BOLEH' });
    assert.equal(
        (await admin.query('SELECT info FROM failure WHERE failure_id=2'))[0][0].info,
        'LAIN'
    );
    assert.equal((await request('/api/failures', 'GET', undefined, {})).status, 401);
    console.log(
        `PASS: ${checks} focused PHP/Express Failure comparisons; all 5 actions, legacy reasons/IDs, global variant loss, stock rollback and store isolation. Artifacts: ${directory}`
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
