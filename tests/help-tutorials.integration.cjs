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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-help-tutorial-integration-'));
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
        MGO_HELP_TEST: '1',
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
    const next = new Date(today + 'T00:00:00Z');
    next.setUTCMonth(next.getUTCMonth() + 1, 1);
    const sql = (
        (await fs.readFile(path.join(fixtures, 'payments.sql'), 'utf8')) +
        '\n' +
        (await fs.readFile(path.join(fixtures, 'help-tutorials.sql'), 'utf8'))
    )
        .replaceAll('{{TODAY}}', today)
        .replaceAll('{{PREVIOUS}}', previous.toISOString().slice(0, 10))
        .replaceAll('{{MONTH}}', today.slice(0, 7))
        .replaceAll('{{NEXT}}', next.toISOString().slice(0, 7));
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
        }
        await require('./fixtures/nativeAuth.cjs').seed(admin);
    }
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function phpCase(config, fixture = 'help-tutorials.php') {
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
    const normalize = (value) =>
        typeof value === 'string'
            ? value.replace(/help_[a-f0-9]+_\d+\.(png|jpeg|jpg|gif|webp)/g, '<upload>.$1')
            : Array.isArray(value)
              ? value.map(normalize)
              : value && typeof value === 'object'
                ? Object.fromEntries(
                      Object.entries(value).map(([key, entry]) => [key, normalize(entry)])
                  )
                : value;
    async function state() {
        return normalize((await admin.query('SELECT * FROM help_center ORDER BY id'))[0]);
    }
    for (const [endpoint, method, action, handler, body] of [
        ['/api/helps', 'GET', 'helps', 'index', null],
        [
            '/api/helps',
            'POST',
            'create_help',
            'create',
            {
                category: ' bug ',
                subject: ' uji ',
                detail: ' detail ',
                status: 'DITOLAK',
                datetime: ' 2026-12-06 10:00:00 ',
            },
        ],
        ['/api/tutorials', 'GET', 'tutorials', 'tutorials', null],
    ]) {
        await reset();
        const actual = await request(endpoint, method, body),
            after = await state();
        await reset();
        const expected = await phpCase({ handler, body: body || {} }),
            source = await state();
        assert.equal(actual.status, expected.status);
        assert.deepEqual(actual.body, expected.body, action);
        assert.deepEqual(after, source, action + ' database');
        checks++;
    }
    const phpPort = await freePort();
    phpServer = spawn(
        php,
        [
            '-d',
            'upload_max_filesize=6M',
            '-d',
            'post_max_size=8M',
            '-S',
            '127.0.0.1:' + phpPort,
            '-t',
            fixtures,
        ],
        { env: { ...process.env, MGO_CASE: '{}' }, windowsHide: true, stdio: 'ignore' }
    );
    for (let i = 0; i < 100; i++) {
        try {
            await fetch('http://127.0.0.1:' + phpPort + '/help-tutorials.php?handler=tutorials');
            break;
        } catch {
            await sleep(50);
        }
    }
    async function uploadHelp(target, filename, buffer) {
        const form = new FormData();
        form.set('category', 'bug');
        form.set('subject', 'gambar');
        form.set('detail', 'uji');
        form.set('picture', new Blob([buffer]), filename);
        const response = await fetch(
            target === 'node'
                ? base + '/api/helps'
                : 'http://127.0.0.1:' + phpPort + '/help-tutorials.php?handler=create',
            {
                method: 'POST',
                headers:
                    target === 'node'
                        ? { Cookie: credentials.header, Origin: 'http://localhost:5173' }
                        : {},
                body: form,
            }
        );
        return { status: response.status, body: await response.json() };
    }
    for (const [filename, buffer] of [
        ['gambar.png', image],
        ['gambar.txt', image],
        ['besar.png', Buffer.alloc(5 * 1024 * 1024 + 1)],
    ]) {
        await reset();
        const actual = await uploadHelp('node', filename, buffer),
            after = await state();
        await reset();
        const expected = await uploadHelp('php', filename, buffer),
            source = await state();
        assert.deepEqual(actual, expected, filename);
        assert.deepEqual(after, source, filename + ' database');
        checks++;
    }
    assert.equal((await request('/api/helps', 'GET', undefined, {})).status, 401);
    assert.equal((await request('/api/tutorials', 'GET', undefined, {})).status, 200);
    assert.equal((await request('/api/helps/status', 'GET', {})).status, 404);
    console.log(
        `PASS: ${checks} focused PHP/Express Help/Tutorial comparisons; answers, user scope, uploads, limits, tutorial ordering/updated_at/URLs and public access. Artifacts: ${directory}`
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
