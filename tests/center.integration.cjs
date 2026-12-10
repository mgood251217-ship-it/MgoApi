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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-center-integration-'));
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
        MGO_AUTH_TEST: '1',
        MGO_CENTER_TEST: '1',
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
    process.env.AUTH_STATE_PATH = path.join(directory, 'auth-state');
    process.env.MGO_TICKET_FILE = path.join(directory, 'tickets.json');
    const hash = await require('bcryptjs').hash('MgoTest123!', 4);
    const sql =
        (await fs.readFile(path.join(fixtures, 'auth.sql'), 'utf8')).replaceAll('{{HASH}}', hash) +
        '\n' +
        (await fs.readFile(path.join(repo, 'migrations/auth.sql'), 'utf8'));
    await admin.query(
        'CREATE DATABASE mgo_product_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE mgo_product_test;' +
            sql
    );
    await fs.mkdir(path.join(upload, 'temp/dataset'), { recursive: true });
    await fs.writeFile(path.join(upload, 'temp/dataset/store_8.json'), '{}');
    await admin.query(`
        ALTER TABLE administrator ADD username VARCHAR(100), ADD name VARCHAR(100), ADD password VARCHAR(255);
        UPDATE administrator SET username='owner',name='OWNER',password='${hash}' WHERE administrator_id=11;
        INSERT INTO administrator VALUES(12,'TEAM','team','TEAM','${hash}'),(13,'OTHER','other','OTHER','${hash}');
        ALTER TABLE stores ADD branch VARCHAR(100) DEFAULT '';
        CREATE TABLE administrator_permissions(administrator_id INT,permission VARCHAR(100),allowed TINYINT,PRIMARY KEY(administrator_id,permission));
        CREATE TABLE orders(order_id INT PRIMARY KEY,store_id INT);
        INSERT INTO orders VALUES(101,8);
        CREATE TABLE payment(payment_id INT PRIMARY KEY,store_id INT,nominal DECIMAL(15,2));
        INSERT INTO payment VALUES(1,8,10000.20);
        CREATE TABLE locations(store_id INT,name VARCHAR(100),latitude DECIMAL(12,8),longitude DECIMAL(12,8));
        INSERT INTO locations VALUES(8,'CABANG',-6.9000,107.6000);
        CREATE TABLE help_center(id INT PRIMARY KEY,user_id INT,category VARCHAR(100),subject TEXT,detail TEXT,answer TEXT,status VARCHAR(30),datetime DATETIME,picture TEXT);
        INSERT INTO help_center VALUES(1,1,'BUG','TEST','DETAIL','','OPEN','2026-12-07 10:00:00','');
        INSERT INTO login_activity(user_id,store_id,date,address,source,administrator_id) VALUES(1,8,'2026-12-07 10:00:00','192.0.2.1','DESKTOP',11);
    `);
    await admin.query(await fs.readFile(path.join(repo, 'migrations/center-auth.sql'), 'utf8'));
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const origin = 'https://center.mgood.my.id';
    let checks = 0;
    async function request(route, body, token, extra = {}) {
        const response = await fetch(base + '/api/center' + route, {
            method: body ? 'POST' : 'GET',
            headers: {
                Origin: origin,
                Connection: 'close',
                ...(body ? { 'Content-Type': 'application/json' } : {}),
                ...(token ? { Authorization: 'Bearer ' + token } : {}),
                ...extra,
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        checks++;
        return { status: response.status, body: await response.json() };
    }
    async function phpCase(module, query = {}) {
        const result = await exec(php, [path.join(fixtures, 'center.php')], {
            env: {
                ...process.env,
                MGO_CASE: JSON.stringify({ module, query }),
                CENTER_API_URL: base + '/api/center',
                MGO_CENTER_TOKEN: token,
            },
            windowsHide: true,
            timeout: 10000,
        });
        return JSON.parse(result.stdout);
    }
    function canonical(value, key = '') {
        if (Array.isArray(value)) return value.map((item) => canonical(item));
        if (value && typeof value === 'object')
            return Object.fromEntries(
                Object.entries(value).map(([name, item]) => [name, canonical(item, name)])
            );
        if (value !== null && /^(id|.*_id|allowed|totalCabang|totalUsers|totalOrders)$/.test(key))
            return Number(value);
        return value;
    }
    const owner = await request('/auth/login', { usernames: ' OWNER ', password: 'MgoTest123!' });
    assert.equal(owner.status, 200);
    assert.equal(owner.body.data.administrator.administrator_id, 11);
    assert(!JSON.stringify(owner.body).includes(hash));
    const token = owner.body.data.token;
    assert.equal((await request('/auth/session', null, token)).status, 200);
    assert.equal(
        (await request('/auth/login', { usernames: 'owner', password: 'wrong' })).status,
        401
    );
    assert.equal((await request('/dashboard')).status, 401);
    assert.equal(
        (
            await request(
                '/dashboard',
                null,
                require('../src/utils/jwt').signToken({
                    user_id: 1,
                    store_id: 8,
                    role: 'ADMIN',
                    sid: 'a'.repeat(64),
                })
            )
        ).status,
        401
    );
    const userEndpoint = await fetch(base + '/api/?action=session', {
        headers: { Authorization: 'Bearer ' + token },
    });
    assert.equal(userEndpoint.status, 401);
    checks++;
    const [team, other] = await Promise.all(
        ['team', 'other'].map((usernames) =>
            request('/auth/login', { usernames, password: 'MgoTest123!' })
        )
    );
    const teamToken = team.body.data.token,
        otherToken = other.body.data.token;
    assert.equal((await request('/login-activity', null, teamToken)).status, 403);
    assert.equal((await request('/administrator-access', null, teamToken)).status, 403);
    assert.equal(
        (
            await request(
                '/administrator-access',
                { administrator_id: 12, permissions: ['not_a_permission'] },
                token
            )
        ).status,
        400
    );
    assert.equal(
        (await request('/administrator-access', { administrator_id: 11, permissions: [] }, token))
            .status,
        400
    );
    assert.equal(
        (
            await request(
                '/administrator-access',
                { administrator_id: 12, permissions: ['edit_product'] },
                token
            )
        ).status,
        200
    );
    const permissions = (await request('/permissions', null, teamToken)).body.data.permissions;
    assert.equal(permissions.edit_product, 1);
    assert.equal(permissions.add_product, 0);
    const phpPermissions = await phpCase('permissions');
    assert.deepEqual(permissions, phpPermissions.permissions);
    assert.deepEqual(
        require('../src/utils/centerPermissions').definitions,
        phpPermissions.definitions
    );
    checks++;
    assert.equal(
        (
            await request(
                '/administrator-access',
                { administrator_id: 12, permissions: [] },
                teamToken
            )
        ).status,
        403
    );
    assert.equal((await request('/permissions', null, token)).body.data.all, true);
    const data = (await request('/dashboard', null, token)).body.data;
    assert.equal(Number(data.totalCabang), 2);
    assert.equal(
        Number(data.totalUsers),
        2,
        'Deleted users must not count toward dashboard totals'
    );
    assert.equal(Number(data.totalOrders), 1);
    assert.equal(data.totalTransaksiFormatted, 'Rp 10.000');
    assert.equal(data.locations[0].latitude, -6.9);
    assert.deepEqual(canonical(data), canonical(await phpCase('dashboard')));
    checks++;
    const emptyDashboard = (await request('/dashboard', null, otherToken)).body.data;
    assert.equal(Number(emptyDashboard.totalCabang), 0);
    assert.equal(Number(emptyDashboard.totalUsers), 0);
    assert.equal(Number(emptyDashboard.totalOrders), 0);
    assert.equal(emptyDashboard.totalTransaksiFormatted, 'Rp 0');
    assert.deepEqual(emptyDashboard.locations, []);
    await admin.query(`
        UPDATE stores SET administrator='OTHER' WHERE store_id=14;
        INSERT INTO users(user_id,store_id,name) VALUES(4,14,'OTHER USER');
        INSERT INTO orders VALUES(102,14);
        INSERT INTO payment VALUES(2,14,20000);
        INSERT INTO locations VALUES(14,'OTHER BRANCH',-7,108);
    `);
    for (const [credential, branches, users, orders, amount, locationIds] of [
        [token, 2, 3, 2, 'Rp 30.000', [8, 14]],
        [teamToken, 1, 2, 1, 'Rp 10.000', [8]],
        [otherToken, 1, 1, 1, 'Rp 20.000', [14]],
    ]) {
        const response = await request('/dashboard?access=ALL&store_id=14', null, credential);
        assert.equal(response.status, 200);
        const summary = response.body.data;
        assert.equal(Number(summary.totalCabang), branches);
        assert.equal(Number(summary.totalUsers), users);
        assert.equal(Number(summary.totalOrders), orders);
        assert.equal(summary.totalTransaksiFormatted, amount);
        assert.deepEqual(
            summary.locations.map((row) => Number(row.store_id)).sort((a, b) => a - b),
            locationIds
        );
        checks++;
    }
    await admin.query(`
        DELETE FROM users WHERE user_id=4;
        DELETE FROM orders WHERE order_id=102;
        DELETE FROM payment WHERE payment_id=2;
        DELETE FROM locations WHERE store_id=14;
        UPDATE stores SET administrator='TEAM' WHERE store_id=14;
    `);
    const activity = await request(
        '/login-activity?start_date=2026-12-07&end_date=2026-12-07&store_id=8&source=DESKTOP&page=99',
        null,
        token
    );
    assert.equal(activity.status, 200);
    assert.equal(activity.body.data.total, 1);
    assert.equal(activity.body.data.page, 1);
    assert.equal(activity.body.data.rows[0].address, '192.0.2.1');
    assert.deepEqual(
        canonical(activity.body.data),
        canonical(
            await phpCase('login-activity', {
                start_date: '2026-12-07',
                end_date: '2026-12-07',
                store_id: 8,
                source: 'DESKTOP',
                page: 99,
            })
        )
    );
    checks++;
    assert.equal((await request('/login-activity?start_date=2025-02-29', null, token)).status, 400);
    assert.equal(
        (await request('/login-activity?start_date=2026-12-08&end_date=2026-12-07', null, token))
            .status,
        400
    );
    assert.equal((await request('/login-activity?store_id=999', null, token)).status, 400);
    assert.equal((await request('/helpdesk', null, teamToken)).body.data[0].subject, 'TEST');
    assert.equal(
        (await request('/helpdesk/1/answer', { answer: ' Jawaban baru ' }, token)).status,
        200
    );
    assert.equal(
        (await request('/helpdesk/1/status', { status: ' finished ' }, token)).status,
        200
    );
    assert.equal(
        (await request('/helpdesk/1/status', { status: 'FINISHED, access=ALL' }, token)).status,
        400
    );
    assert.equal((await request('/helpdesk/999/answer', { answer: 'test' }, token)).status, 404);
    assert.equal((await request('/helpdesk/1/answer', { answer: [] }, token)).status, 400);
    const [[ticket]] = await admin.query('SELECT answer,status FROM help_center WHERE id=1');
    assert.deepEqual(ticket, { answer: 'Jawaban baru', status: 'FINISHED' });
    assert.deepEqual(
        canonical((await request('/helpdesk', null, token)).body.data),
        canonical(await phpCase('helpdesk'))
    );
    checks++;
    assert.equal(
        (
            await request('/helpdesk/1/answer', { answer: 'csrf' }, token, {
                Origin: 'https://evil.example',
            })
        ).status,
        403
    );
    assert.equal(
        (await request('/auth/login', { usernames: 'owner', password: 'x'.repeat(70000) })).status,
        413
    );
    const authRequest = require('../src/requests/center/AuthRequest');
    await assert.rejects(
        authRequest.validate({
            hostname: 'api.mgood.my.id',
            ip: '192.0.2.1',
            body: {},
            get: () => 'desktop-app',
        }),
        { business: true }
    );
    checks++;
    // Izin dan cakupan toko dicek ulang pada setiap request, bukan dari claim token.
    const express = require('express');
    const guardApp = express();
    const guards = require('../src/middleware/CenterPermissionMiddleware');
    guardApp.get(
        '/:storeId',
        require('../src/middleware/CenterAuthMiddleware').protect,
        guards.permit('edit_product'),
        guards.store,
        (req, res) => res.json({ success: true, store: req.centerStore })
    );
    guardApp.use(require('../src/middleware/errorHandler'));
    const guarded = http.createServer(guardApp);
    await new Promise((resolve) => guarded.listen(0, '127.0.0.1', resolve));
    try {
        async function scoped(store, credential = teamToken) {
            checks++;
            return fetch('http://127.0.0.1:' + guarded.address().port + '/' + store, {
                headers: { Authorization: 'Bearer ' + credential },
            });
        }
        assert.equal((await scoped(8)).status, 200);
        assert.equal((await scoped(8, otherToken)).status, 403);
        await admin.query("UPDATE stores SET administrator='OTHER' WHERE store_id=14");
        assert.equal((await scoped(14)).status, 403);
        assert.equal((await scoped(14, token)).status, 200);
        await admin.query(
            "UPDATE administrator_permissions SET allowed=0 WHERE administrator_id=12 AND permission='edit_product'"
        );
        assert.equal((await scoped(8)).status, 403);
    } finally {
        guarded.close();
        guarded.closeAllConnections();
    }
    const second = (await request('/auth/login', { usernames: 'owner', password: 'MgoTest123!' }))
        .body.data.token;
    assert.equal((await request('/auth/logout', {}, token)).status, 200);
    assert.equal((await request('/dashboard', null, token)).status, 401);
    assert.equal((await request('/dashboard', null, second)).status, 200);
    await admin.query("UPDATE administrator SET access='TEAM' WHERE administrator_id=11");
    assert.equal((await request('/login-activity', null, second)).status, 403);
    await admin.query("UPDATE administrator SET password='changed' WHERE administrator_id=11");
    assert.equal((await request('/dashboard', null, second)).status, 401);
    await admin.query('DELETE FROM administrator WHERE administrator_id=12');
    assert.equal((await request('/dashboard', null, teamToken)).status, 401);
    console.log(
        'PASS: ' +
            checks +
            ' Center API checks; sessions, users/admin separation, CSRF, bounded login, permissions/ALL/branch, dashboard, login activity, helpdesk, live access/password changes and logout isolation. Artifacts: ' +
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
        if (admin) await admin.end();
        if (daemon && daemon.exitCode === null) daemon.kill();
    });
