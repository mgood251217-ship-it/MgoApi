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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-users-integration-'));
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
        MGO_USERS_TEST: '1',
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
    const sql = await fs.readFile(path.join(fixtures, 'users.sql'), 'utf8');
    const marker = {
        users_updated_at: 2000000000,
        products_updated_at: 500,
        notifications_updated_at: 123,
    };
    const oldImage = await sharp({
        create: { width: 24, height: 24, channels: 4, background: '#234567' },
    })
        .png()
        .toBuffer();
    async function reset(legacy = false) {
        await admin.query(
            'DROP DATABASE IF EXISTS mgo_product_test; CREATE DATABASE mgo_product_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE mgo_product_test; ' +
                sql
        );
        if (legacy) await admin.query('ALTER TABLE users DROP production_sections');
        for (const root of [upload, phpUpload]) {
            await fs.mkdir(path.join(root, 'temp/dataset'), { recursive: true });
            await fs.mkdir(path.join(root, 'image/user'), { recursive: true });
            await fs.writeFile(
                path.join(root, 'temp/dataset/store_8.json'),
                JSON.stringify(marker)
            );
            await fs.writeFile(path.join(root, 'image/user/old.png'), oldImage);
        }
        await require('./fixtures/nativeAuth.cjs').seed(admin);
    }
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function phpCase(config, fixture = 'users.php') {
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
    const adminToken = token({ user_id: 1, store_id: 8, role: 'ADMIN' });
    const endpoints = {
        users: ['/api/users', 'GET'],
        update_user: [(body) => `/api/users/${body.user_id}`, 'PUT'],
        get_initial: ['/api/users/initials', 'GET'],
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
    const fields = {
        user_id: 2,
        name: '  Nama Baru  ',
        username: '  OPERATOR.BARU  ',
        password: '',
        role: ' user ',
        initial: ' np ',
        old_picture: 'old.png',
    };
    let checks = 0;
    for (const legacy of [false, true]) {
        await reset(legacy);
        await admin.query('UPDATE users SET picture=NULL WHERE user_id=3');
        for (const [action, handler] of [
            ['users', 'index'],
            ['get_initial', 'getInitial'],
        ]) {
            const actual = await request(action),
                expected = await phpCase({ handler });
            assert.equal(actual.status, 200);
            assert.deepEqual(actual.body, expected, action + ' legacy=' + legacy);
            assert.equal(actual.headers.get('x-mgo-store-id'), '8');
            assert.equal(actual.headers.get('x-mgo-notifications-version'), '123');
            checks++;
        }
    }
    const cases = [
        [fields],
        [{ ...fields, user_id: 3, role: 'PRODUKSI', old_picture: '' }],
        [{ ...fields, user_id: 5, role: 'PRODUKSI', old_picture: '' }],
        [{ ...fields, user_id: 7, role: 'PRODUKSI', old_picture: '' }],
        [
            {
                ...fields,
                role: 'PRODUKSI',
                production_sections: ' engrave ',
                production_sections_present: '1',
            },
        ],
        [{ ...fields, role: 'PRODUKSI', production_sections_present: '1' }],
        [{ ...fields, role: 'PRODUKSI', production_sections: ['INDOOR', 'DTF'] }],
        [{ ...fields, role: 'PRODUKSI', production_sections: ['DTF', 'DTF'] }],
        [{ ...fields, role: 'PRODUKSI', production_sections: 'WRONG' }],
        [{ ...fields, role: 'PRODUKSI', production_sections: [4] }],
        [{ ...fields, role: 'PRODUKSI' }, true],
        [{ ...fields, role: 'PRODUKSI', production_sections: 'DTF' }, true],
        [{ ...fields, production_sections: 'IGNORED' }],
        [{ ...fields, username: 'deleted' }],
        [{ ...fields, username: 'other' }],
        [{ ...fields, user_id: 0 }],
        [{ ...fields, user_id: 9 }],
        [{ ...fields, user_id: 8 }],
        [
            {
                user_id: 2,
                name: 'OPERATOR',
                username: 'operator',
                role: 'USER',
                initial: 'OP',
                old_picture: 'old.png',
            },
        ],
    ];
    async function state() {
        const [rows] = await admin.query('SELECT * FROM users ORDER BY user_id');
        return rows;
    }
    for (const [body, legacy = false] of cases) {
        await reset(legacy);
        const actual = await request('update_user', body),
            actualState = await state();
        const cache = JSON.parse(await fs.readFile(path.join(upload, 'temp/dataset/store_8.json')));
        await reset(legacy);
        const expected = await phpCase({ handler: 'update', body }),
            expectedState = await state();
        const phpCache = JSON.parse(
            await fs.readFile(path.join(phpUpload, 'temp/dataset/store_8.json'))
        );
        assert.equal(actual.status, 200);
        assert.deepEqual(actual.body, expected, JSON.stringify(body));
        assert.deepEqual(actualState, expectedState, 'User DB');
        assert.deepEqual(cache, phpCache, 'User cache');
        checks++;
    }
    await reset();
    const production = require('../src/utils/userProduction');
    for (const data of [
        { input: {}, role: 'PRODUKSI', previous: 'SUBLIM', available: true },
        {
            input: { production_sections_present: '1' },
            role: 'PRODUKSI',
            previous: 'INDOOR',
            available: true,
        },
        {
            input: { production_sections: ['SUBLIM', 'INDOOR'] },
            role: 'PRODUKSI',
            previous: null,
            available: true,
        },
        { input: {}, role: 'PRODUKSI', previous: null, available: false },
    ]) {
        let actual;
        try {
            actual = {
                value: production.requestedProductionSections(
                    data.input,
                    data.role,
                    data.previous,
                    data.available
                ),
            };
        } catch (e) {
            actual = { error: e.message };
        }
        assert.deepEqual(actual, await phpCase({ mode: 'production', ...data }));
        checks++;
    }
    assert.deepEqual(production.productionOrderCategories('INDOOR'), [
        'INDOOR',
        'DTF UV',
        'ANEKA CETAK',
        'LASER A3',
    ]);
    for (const plain of ['new-password-123', '0']) {
        for (const backend of ['node', 'php']) {
            await reset();
            const body = { ...fields, password: plain };
            if (backend === 'node') assert((await request('update_user', body)).body.success);
            else assert((await phpCase({ handler: 'update', body })).success);
            const [[row]] = await admin.query('SELECT password FROM users WHERE user_id=2');
            if (plain === '0') assert.equal(row.password, 'old-hash');
            else {
                assert((await phpCase({ mode: 'password', plain, hash: row.password })).valid);
                assert(await require('../src/utils/password').comparePassword(plain, row.password));
            }
        }
    }
    await reset();
    assert.equal((await request('users', undefined, {})).status, 401);
    assert.equal(
        (await request('users', undefined, { Authorization: 'Bearer ' + adminToken })).status,
        200
    );
    const userToken = token({ user_id: 2, store_id: 8, role: 'USER' });
    assert.equal(
        (await request('update_user', fields, { Authorization: 'Bearer ' + userToken })).status,
        403
    );
    const managerToken = token({ user_id: 9, store_id: 14, role: 'MANAGER' });
    assert.equal(
        (await request('users', undefined, { Authorization: 'Bearer ' + managerToken })).body.data
            .length,
        1
    );
    const managerBody = {
        ...fields,
        user_id: 9,
        username: 'manager.new',
        old_picture: 'other.png',
    };
    assert.equal(
        (await request('update_user', managerBody, { Authorization: 'Bearer ' + managerToken }))
            .body.success,
        true
    );
    await admin.query("UPDATE users SET role='USER' WHERE user_id=1");
    assert.equal((await request('users')).status, 401);
    await reset();
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal((await request('users', undefined, { Cookie: 'PHPSESSID=' + sid })).status, 401);
    for (const action of ['create_user', 'delete_user'])
        assert.equal((await request(action, fields)).status, 404);
    assert.deepEqual(Object.keys(require('../src/routes/UserRoutes')).sort(), [
        'get_initial',
        'update_user',
        'users',
    ]);

    // Upload asli ke HTTP PHP diperlukan agar is_uploaded_file() benar-benar dijalankan.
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
            path.join(fixtures, 'users.php'),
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
            if (phpServer.exitCode !== null) throw Error('PHP HTTP fixture gagal.');
            await sleep(50);
        }
    }
    async function uploadTo(backend, buffer, filename, body = fields, mime = 'image/png') {
        const form = new FormData();
        for (const [key, value] of Object.entries(body)) form.set(key, String(value));
        form.set('picture', new Blob([buffer], { type: mime }), filename);
        const response = await fetch(
            backend === 'node' ? base + `/api/users/${fields.user_id}` : phpBase,
            {
                method: 'POST',
                headers: {
                    Origin: 'http://localhost:5173',
                    Cookie: credentials.header,
                    Connection: 'close',
                },
                body: form,
                signal: AbortSignal.timeout(15000),
            }
        );
        return response.json();
    }
    const jpeg = await sharp(oldImage).jpeg().toBuffer(),
        gif = await sharp(oldImage).gif().toBuffer();
    const largeImage = await sharp({
        create: { width: 1600, height: 1000, channels: 4, background: '#234567' },
    })
        .png()
        .toBuffer();
    for (const [buffer, filename, mime] of [
        [oldImage, 'photo.png', 'application/octet-stream'],
        [jpeg, 'photo.jpeg', 'image/jpeg'],
        [gif, 'photo.gif', 'image/gif'],
        [largeImage, 'resize.png', 'image/png'],
        [Buffer.from('invalid'), 'photo.png', 'image/png'],
        [oldImage, 'photo.txt', 'text/plain'],
        [oldImage, 'photo.jpg', 'image/jpeg'],
        [Buffer.alloc(2 * 1024 * 1024 + 1), 'large.png', 'image/png'],
    ]) {
        await reset();
        const actual = await uploadTo('node', buffer, filename, fields, mime),
            nodeState = await state();
        if (actual.success)
            await assert.rejects(fs.stat(path.join(upload, 'image/user/old.png')), {
                code: 'ENOENT',
            });
        await reset();
        const expected = await uploadTo('php', buffer, filename, fields, mime),
            phpState = await state();
        assert.deepEqual(actual, expected, 'Upload ' + filename);
        if (actual.success) {
            const sourceImage = await sharp(buffer).metadata(),
                scale = Math.min(1200 / sourceImage.width, 1200 / sourceImage.height, 1);
            for (const [root, row] of [
                [upload, nodeState[1]],
                [phpUpload, phpState[1]],
            ]) {
                const image = await sharp(path.join(root, 'image/user', row.picture)).metadata();
                assert.equal(image.format, sourceImage.format);
                assert.equal(image.width, Math.floor(sourceImage.width * scale));
                assert.equal(image.height, Math.floor(sourceImage.height * scale));
            }
            nodeState[1].picture = '<generated>';
            phpState[1].picture = '<generated>';
        }
        assert.deepEqual(nodeState, phpState, 'Upload DB');
        checks++;
    }
    await reset();
    const filesBefore = await fs.readdir(path.join(upload, 'image/user'));
    const failedUpload = await uploadTo('node', oldImage, 'photo.png', {
        ...fields,
        username: 'deleted',
    });
    assert.equal(failedUpload.success, false);
    assert.deepEqual(await fs.readdir(path.join(upload, 'image/user')), filesBefore);
    assert.deepEqual(await fs.readFile(path.join(upload, 'image/user/old.png')), oldImage);
    const outside = path.join(upload, 'image/sentinel.png');
    await fs.writeFile(outside, 'do not delete');
    assert(
        (
            await uploadTo('node', oldImage, 'photo.png', {
                ...fields,
                old_picture: '../sentinel.png',
            })
        ).success
    );
    assert.equal(await fs.readFile(outside, 'utf8'), 'do not delete');
    await reset();
    const beforeDbFailure = await fs.readdir(path.join(upload, 'image/user'));
    await admin.query(
        "CREATE TRIGGER reject_user_update BEFORE UPDATE ON users FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test update rejected'"
    );
    assert.equal((await uploadTo('node', oldImage, 'photo.png')).success, false);
    assert.deepEqual(await fs.readdir(path.join(upload, 'image/user')), beforeDbFailure);
    assert.deepEqual(await fs.readFile(path.join(upload, 'image/user/old.png')), oldImage);
    assert.equal(
        JSON.parse(await fs.readFile(path.join(upload, 'temp/dataset/store_8.json')))
            .users_updated_at,
        marker.users_updated_at
    );
    await reset();
    const urlencoded = await fetch(base + `/api/users/${fields.user_id}`, {
        method: 'PUT',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(fields),
    });
    assert.equal((await urlencoded.json()).success, true);
    await reset();
    await admin.query('UPDATE users SET store_id=14 WHERE store_id=8');
    const emptyToken = token({ user_id: 9, store_id: 14, role: 'MANAGER' });
    await admin.query('UPDATE users SET store_id=8 WHERE user_id=9');
    assert.equal(
        (await request('users', undefined, { Authorization: 'Bearer ' + emptyToken })).status,
        401
    );
    console.log(
        `PASS: ${checks} PHP/Express Users comparisons; 3 actions, production settings, schema fallback, passwords, cache, auth and real multipart uploads. Artifacts: ${directory}`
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
