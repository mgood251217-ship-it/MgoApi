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
const sharp = require('sharp');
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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-stores-integration-'));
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
        MGO_STORE_TEST: '1',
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
    const sql = await fs.readFile(path.join(fixtures, 'stores.sql'), 'utf8');
    const marker = {
        machines_updated_at: 2000000000,
        products_updated_at: 500,
        notifications_updated_at: 123,
    };
    const oldImage = await sharp({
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
            await fs.mkdir(path.join(root, 'image/store'), { recursive: true });
            await fs.writeFile(
                path.join(root, 'temp/dataset/store_8.json'),
                JSON.stringify(marker)
            );
            await fs.writeFile(path.join(root, 'image/store/logo.png'), oldImage);
        }
        await require('./fixtures/nativeAuth.cjs').seed(admin);
    }
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function phpCase(config, fixture = 'stores.php') {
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
    const endpoints = {
        store: ['/api/store', 'GET'],
        machines: ['/api/machines', 'GET'],
        create_machine: ['/api/machines', 'POST'],
        update_machine: [(body) => `/api/machines/${body.machine_id}`, 'PUT'],
    };
    async function request(action, body, auth = { Cookie: credentials.header }) {
        const [endpoint, method] = endpoints[action];
        const response = await fetch(
            base + (typeof endpoint === 'function' ? endpoint(body) : endpoint),
            {
                method,
                headers: {
                    Origin: 'http://localhost:5173',
                    Connection: 'close',
                    ...auth,
                    ...(body ? { 'Content-Type': 'application/json' } : {}),
                },
                body: body ? JSON.stringify(body) : undefined,
                signal: AbortSignal.timeout(10000),
            }
        );
        return { status: response.status, headers: response.headers, body: await response.json() };
    }
    let checks = 0;
    const readActions = { store: 'store', machines: 'machines', store_names: 'storeName' };
    for (const storeId of [8, 99]) {
        const auth = {
            Authorization:
                'Bearer ' +
                token({ user_id: storeId === 8 ? 1 : 4, store_id: storeId, role: 'ADMIN' }),
        };
        for (const [action, handler] of Object.entries(readActions)) {
            const actual = await request(action, undefined, auth),
                expected = await phpCase({ handler, store: storeId });
            assert.equal(actual.status, expected.status);
            assert.deepEqual(actual.body, expected.body, action + '/' + storeId);
            assert.equal(actual.headers.get('x-mgo-store-id'), String(storeId));
            checks++;
        }
    }
    const writes = [
        ['create_machine', 'createMachine', { name: ' Mesin Baru ', type: ' DTF ', store_id: 14 }],
        ['create_machine', 'createMachine', {}],
        ['create_machine', 'createMachine', { name: 0, type: 0 }],
        [
            'update_machine',
            'updateMachine',
            { machine_id: ' 10 ', name: ' Ubah Mesin ', type: ' LASER ' },
        ],
        ['update_machine', 'updateMachine', { machine_id: 10, name: 'Mesin Z', type: 'OUTDOOR' }],
        ['update_machine', 'updateMachine', { machine_id: 0 }],
        ['update_machine', 'updateMachine', {}],
        ['delete_machine', 'deleteMachine', { machine_id: 10 }],
        ['delete_machine', 'deleteMachine', { machine_id: 999 }],
        ['delete_machine', 'deleteMachine', { machine_id: 20 }],
        ['delete_machine', 'deleteMachine', { machine_id: 0 }],
        ['delete_machine', 'deleteMachine', {}],
    ];
    async function state() {
        const [rows] = await admin.query('SELECT * FROM machine ORDER BY machine_id');
        return rows;
    }
    for (const [action, handler, body] of writes) {
        await reset();
        const actual = await request(action, body),
            nodeState = await state();
        const nodeCache = JSON.parse(
            await fs.readFile(path.join(upload, 'temp/dataset/store_8.json'))
        );
        await reset();
        const expected = await phpCase({ handler, body }),
            phpState = await state();
        const phpCache = JSON.parse(
            await fs.readFile(path.join(phpUpload, 'temp/dataset/store_8.json'))
        );
        assert.equal(actual.status, expected.status);
        assert.deepEqual(actual.body, expected.body, action + JSON.stringify(body));
        assert.deepEqual(nodeState, phpState, action + ' DB');
        assert.deepEqual(nodeCache, phpCache, action + ' cache');
        checks++;
    }
    await reset();
    for (const id of [20, 999]) {
        const before = await state();
        const rejected = await request('update_machine', {
            machine_id: id,
            name: 'TIDAK BOLEH',
            type: 'DTF',
        });
        assert.equal(rejected.status, 500);
        assert.equal(rejected.body.success, false);
        assert.deepEqual(await state(), before);
        assert.deepEqual(
            JSON.parse(await fs.readFile(path.join(upload, 'temp/dataset/store_8.json'))),
            marker
        );
    }
    assert.equal((await request('store', undefined, {})).status, 401);
    assert.equal((await request('machines', undefined, {})).status, 401);
    const userAuth = {
        Authorization: 'Bearer ' + token({ user_id: 2, store_id: 8, role: 'USER' }),
    };
    assert.equal((await request('machines', undefined, userAuth)).status, 200);
    for (const action of ['create_machine', 'update_machine', 'delete_machine'])
        assert.equal((await request(action, { machine_id: 10 }, userAuth)).status, 403);
    const managerAuth = {
        Authorization: 'Bearer ' + token({ user_id: 3, store_id: 14, role: 'MANAGER' }),
    };
    assert(
        (
            await request(
                'create_machine',
                { name: 'Manager', type: 'DTF', store_id: 8 },
                managerAuth
            )
        ).body.success
    );
    const [[managerMachine]] = await admin.query(
        "SELECT store_id FROM machine WHERE name='Manager'"
    );
    assert.equal(managerMachine.store_id, 14);
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal((await request('store', undefined, { Cookie: 'PHPSESSID=' + sid })).status, 401);
    await admin.query('UPDATE users SET store_id=14 WHERE user_id=1');
    assert.equal((await request('store')).status, 401);
    await reset();
    const multipart = new FormData();
    multipart.set('name', 'Multipart Machine');
    multipart.set('type', 'DTF');
    const formResponse = await fetch(base + '/api/machines', {
        method: 'POST',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
        },
        body: multipart,
    });
    assert((await formResponse.json()).success);
    const encoded = await fetch(base + '/api/machines/10', {
        method: 'PUT',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ machine_id: 10, name: 'URL Encoded', type: 'INDOOR' }),
    });
    assert((await encoded.json()).success);
    await reset();

    const phpPort = await freePort(),
        phpBase = 'http://127.0.0.1:' + phpPort;
    phpServer = spawn(php, ['-S', '127.0.0.1:' + phpPort, path.join(fixtures, 'stores.php')], {
        windowsHide: true,
        stdio: 'ignore',
        env: { ...process.env, MGO_CASE: '{}' },
    });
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
            if (phpServer.exitCode !== null) throw Error('PHP HTTP fixture gagal.');
            await sleep(50);
        }
    }
    const iconHeader = Buffer.alloc(22);
    iconHeader.writeUInt16LE(1, 2);
    iconHeader.writeUInt16LE(1, 4);
    iconHeader[6] = 24;
    iconHeader[7] = 24;
    iconHeader.writeUInt16LE(1, 10);
    iconHeader.writeUInt16LE(32, 12);
    iconHeader.writeUInt32LE(oldImage.length, 14);
    iconHeader.writeUInt32LE(22, 18);
    const logos = [
        ['png.png', oldImage],
        ['jpg.jpg', await sharp(oldImage).jpeg().toBuffer()],
        ['gif.gif', await sharp(oldImage).gif().toBuffer()],
        ['webp.webp', await sharp(oldImage).webp().toBuffer()],
        [
            'svg.svg',
            Buffer.from(
                '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
            ),
        ],
        ['wrong-extension.jpg', oldImage],
        ['logo with spaces.png', oldImage],
        ['logo..brand.png', oldImage],
        ['icon.ico', Buffer.concat([iconHeader, oldImage])],
    ];
    for (const root of [upload, phpUpload])
        for (const [name, buffer] of logos)
            await fs.writeFile(path.join(root, 'image/store', name), buffer);
    for (const root of [upload, phpUpload]) {
        for (const folder of ['buktitf', 'bukti', 'user', 'help_center']) {
            await fs.mkdir(path.join(root, 'image', folder), { recursive: true });
            await fs.writeFile(path.join(root, 'image', folder, 'private.png'), oldImage);
        }
        await fs.writeFile(path.join(root, 'image/store/private.txt'), 'audit-private-data');
        await fs.mkdir(path.join(root, 'image/store/nested'), { recursive: true });
        await fs.writeFile(path.join(root, 'image/store/nested/private.png'), oldImage);
    }
    const logoQueries = [
        {},
        { path: '' },
        { path: '0' },
        { path: 'store/missing.png' },
        ...logos.map(([name]) => ({ path: 'store/' + name })),
        { path: '../store/png.png' },
        { path: 'store\\png.png' },
        { path: 'store/%2e%2e/missing.png' },
        ...['buktitf', 'bukti', 'user', 'help_center'].map((folder) => ({
            path: folder + '/private.png',
        })),
        { path: 'store/../buktitf/private.png' },
        { path: 'store/nested/private.png' },
        { path: 'store/private.txt' },
        { path: '/store/png.png' },
        { path: 'store/..' },
        { path: 'store/.' },
        { path: 'store/png.png:stream' },
        { path: 'store/\0private.png' },
    ];
    for (const query of logoQueries) {
        const responses = await Promise.all(
            [
                base + '/api/stores/logo?' + new URLSearchParams(query),
                phpBase + '/?' + new URLSearchParams(query),
            ].map((url) =>
                fetch(url, {
                    headers: {
                        Origin: 'http://localhost:5173',
                        Connection: 'close',
                    },
                    signal: AbortSignal.timeout(10000),
                })
            )
        );
        const [actual, expected] = responses;
        const validLogo = logos.some(([name]) => query.path === 'store/' + name);
        assert.equal(
            actual.status,
            validLogo ? 200 : !query.path || query.path === '0' ? 400 : 404,
            JSON.stringify(query)
        );
        assert.equal(actual.status, expected.status, JSON.stringify(query));
        const [nodeBytes, phpBytes] = await Promise.all(
            responses.map((response) => response.arrayBuffer().then((value) => Buffer.from(value)))
        );
        if (actual.status === 200) {
            assert.deepEqual(nodeBytes, phpBytes);
            assert.equal(actual.headers.get('content-type'), expected.headers.get('content-type'));
            for (const header of ['content-length', 'cache-control', 'access-control-allow-origin'])
                assert.equal(actual.headers.get(header), expected.headers.get(header), header);
        } else assert.deepEqual(JSON.parse(nodeBytes), JSON.parse(phpBytes));
        checks++;
    }
    const directoryLogo = await fetch(base + '/api/stores/logo?path=store', {
        headers: {
            Origin: 'http://localhost:5173',
            Connection: 'close',
        },
    });
    assert.equal(directoryLogo.status, 404);
    const secretDirectory = path.join(directory, 'outside');
    await fs.mkdir(secretDirectory);
    await fs.writeFile(path.join(secretDirectory, 'private.png'), oldImage);
    await fs.symlink(secretDirectory, path.join(upload, 'image/escape'), 'junction');
    const escaped = await fetch(base + '/api/stores/logo?path=escape/private.png', {
        headers: {
            Origin: 'http://localhost:5173',
            Connection: 'close',
        },
    });
    assert.equal(escaped.status, 404);
    for (const root of [upload, phpUpload]) {
        await fs.symlink(secretDirectory, path.join(root, 'image/store/linked.png'), 'junction');
    }
    for (const url of [base + '/api/stores/logo', phpBase + '/']) {
        for (const suffix of ['&path=store%2Flinked.png', '&path%5B%5D=store%2Fpng.png']) {
            const target = url.includes('?') ? url + suffix : url + '?' + suffix.slice(1);
            assert.equal((await fetch(target)).status, suffix.includes('%5B') ? 400 : 404);
        }
    }
    for (const action of Object.keys(require('../src/routes/StoreRoutes')))
        assert(
            action in readActions ||
                writes.some((row) => row[0] === action) ||
                action === 'store_logo',
            action
        );
    console.log(
        `PASS: ${checks} PHP/Express Store comparisons; all 7 actions, DB/cache, JSON/form-data, PHP cookies/session, JWT, permissions, and streamed logos. Artifacts: ${directory}`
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
