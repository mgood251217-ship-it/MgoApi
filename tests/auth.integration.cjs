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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-auth-integration-'));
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
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    let checks = 0;
    const endpoints = {
        login: ['/api/auth/login', 'POST'],
        desktop_login: ['/api/auth/desktop-login', 'POST'],
        logout: ['/api/auth/logout', 'POST'],
        session: ['/api/auth/session', 'GET'],
    };
    async function request(action, body, auth = {}, extra = {}) {
        const [endpoint, method] = endpoints[action];
        const res = await fetch(base + endpoint, {
            method,
            headers: {
                Origin: 'http://localhost:5173',
                Connection: 'close',
                'X-Client-Type': 'desktop-app',
                ...auth,
                ...extra,
                ...(body ? { 'Content-Type': 'application/json' } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        return {
            status: res.status,
            body: await res.json(),
            cookies: res.headers.getSetCookie(),
            headers: res.headers,
        };
    }
    const phpCase = async (config) =>
        JSON.parse(
            (
                await exec(php, [path.join(fixtures, 'auth.php')], {
                    env: { ...process.env, MGO_CASE: JSON.stringify(config) },
                    windowsHide: true,
                    timeout: 10000,
                })
            ).stdout
        );
    const login = await request(
        'login',
        { username: ' ADMIN ', password: 'MgoTest123!', store_id: 14 },
        {},
        { 'X-Forwarded-For': '203.0.113.99' }
    );
    assert.equal(login.body.success, true);
    assert.equal(login.body.data.user.user_id, 1);
    assert.equal(login.body.data.store.store_id, 8);
    assert(!JSON.stringify(login.body.data).includes('{{HASH}}'));
    checks++;
    const bearer = { Authorization: 'Bearer ' + login.body.data.token },
        jar = login.cookies.map((value) => value.split(';')[0]).join('; ');
    const parsed = require('../src/utils/phpAuth').fromCookies(
        require('../src/utils/phpAuth').cookies(jar),
        process.env.ENCRYPTION_KEY
    );
    assert.equal(parsed.user_id, '1');
    checks++;
    const session = await request('session', undefined, bearer);
    assert.equal(session.body.data.token, login.body.data.token);
    assert.equal(session.body.data.store.store_id, 8);
    assert.equal(
        session.body.data.user.foto_link,
        'https://upload.example.test/image/user/default.png'
    );
    checks++;
    assert.equal((await request('session', undefined, { Cookie: jar })).body.data.user.user_id, 1);
    checks++;
    const legacyJar = jar
        .split('; ')
        .filter((value) => !value.startsWith('mgo_api_token='))
        .join('; ');
    assert.equal((await request('session', undefined, { Cookie: legacyJar })).status, 401);
    const noSid = require('../src/utils/jwt').signToken({ user_id: 1, store_id: 8, role: 'ADMIN' });
    assert.equal(
        (await request('session', undefined, { Authorization: 'Bearer ' + noSid })).status,
        401
    );
    checks++;
    const activity = (await admin.query('SELECT * FROM login_activity'))[0];
    assert.equal(activity[0].source, 'DESKTOP');
    assert.equal(activity[0].store_id, 8);
    assert.equal(activity[0].address, '127.0.0.1');
    checks++;
    // Form dari situs asing tidak boleh mencabut sesi korban, meskipun cookie valid.
    for (const headers of [
        { Origin: 'https://attacker.invalid' },
        { Origin: 'https://mgood.my.id.attacker.invalid' },
        { Origin: 'null' },
        { Origin: 'https://attacker.invalid', Referer: 'http://localhost:5173/orders' },
        { Origin: 'https://attacker.invalid', 'X-Client-Type': 'desktop-app' },
        {},
    ]) {
        const blocked = await fetch(base + '/api/auth/logout', {
            method: 'POST',
            headers: {
                Cookie: jar,
                'Content-Type': 'application/x-www-form-urlencoded',
                ...headers,
            },
            body: 'x=1',
        });
        assert.equal(blocked.status, 403);
        assert.equal((await blocked.json()).data.code, 'CSRF_ORIGIN_DENIED');
        assert.equal((await request('session', undefined, bearer)).status, 200);
    }
    const blockedLogin = await request(
        'login',
        { username: 'admin', password: 'MgoTest123!' },
        {},
        { Origin: 'https://attacker.invalid' }
    );
    assert.equal(blockedLogin.status, 403);
    const cookieLogin = await request('login', { username: 'admin', password: 'MgoTest123!' });
    const cookieJar = cookieLogin.cookies.map((value) => value.split(';')[0]).join('; ');
    const cookieLogout = await fetch(base + '/api/auth/logout', {
        method: 'POST',
        headers: {
            Cookie: cookieJar,
            Origin: 'http://tauri.localhost',
            'Content-Type': 'application/json',
        },
        body: '{}',
    });
    assert.equal(cookieLogout.status, 200);
    assert.equal((await cookieLogout.json()).success, true);
    checks++;
    const secondLogin = await request('login', { username: 'admin', password: 'MgoTest123!' });
    assert.equal(secondLogin.body.success, true);
    const nativeLogout = await fetch(base + '/api/auth/logout', {
        method: 'POST',
        headers: { ...bearer, 'Content-Type': 'application/json' },
        body: '{}',
    });
    const logout = {
        body: await nativeLogout.json(),
        cookies: nativeLogout.headers.getSetCookie(),
    };
    assert.equal(logout.body.success, true);
    assert.equal((await request('session', undefined, bearer)).status, 401);
    assert.equal((await request('session', undefined, { Cookie: jar })).status, 401);
    assert.equal((await request('session', undefined, { Cookie: legacyJar })).status, 401);
    const sid = 'audit-session-without-active-token';
    await fs.writeFile(path.join(sessions, 'sess_' + sid), 'user|' + JSON.stringify(parsed));
    assert.equal((await request('session', undefined, { Cookie: 'PHPSESSID=' + sid })).status, 401);
    // Logout sesi pertama tidak boleh mencabut sesi lain di komputer berbeda.
    assert.equal(
        (
            await request('session', undefined, {
                Authorization: 'Bearer ' + secondLogin.body.data.token,
            })
        ).status,
        200
    );
    assert.equal((await request('session', undefined, { Cookie: legacyJar })).status, 401);
    const secondSid = require('../src/utils/jwt').verifyToken(secondLogin.body.data.token).sid;
    await admin.query('UPDATE mgo_auth_sessions SET expires_at=0 WHERE id=?', [
        require('../src/models/Auth').hash(secondSid),
    ]);
    assert.equal(
        (
            await request('session', undefined, {
                Authorization: 'Bearer ' + secondLogin.body.data.token,
            })
        ).status,
        401
    );
    checks++;

    assert(
        logout.cookies.some(
            (cookie) => cookie.startsWith('user_auth_sig=') && cookie.includes('Expires=')
        )
    );
    checks++;
    assert.equal(
        (await request('login', { username: 'inactive', password: 'MgoTest123!' })).body.success,
        false
    );
    assert.equal(
        (await request('login', { username: 'admin', password: 'wrong' })).body.success,
        false
    );
    checks++;
    const ticket = await phpCase({ mode: 'issue', user: 2 });
    const handoff = await request('desktop_login', { ticket });
    assert.equal(handoff.body.data.user.user_id, 2);
    assert.deepEqual(handoff.body.data.user.production_sections, ['INDOOR']);
    assert.equal((await request('desktop_login', { ticket })).status, 400);
    assert.equal(
        (
            await admin.query(
                'SELECT administrator_id FROM login_activity ORDER BY id DESC LIMIT 1'
            )
        )[0][0].administrator_id,
        11
    );
    checks++;
    const legacyTicket = await phpCase({ mode: 'issue' });
    const legacyUser = await phpCase({ mode: 'consume', ticket: legacyTicket });
    assert.equal(legacyUser.user_id, 1);
    checks++;
    const expires = await phpCase({ mode: 'issue', user: 2 });
    await admin.query('UPDATE desktop_login_tickets SET expires_at=0');
    assert.equal((await request('desktop_login', { ticket: expires })).status, 400);
    checks++;
    for (let i = 0; i < 10; i++)
        assert.equal(
            (await request('login', { username: 'rate-user', password: 'wrong' })).status,
            200
        );
    const limited = await request('login', { username: 'rate-user', password: 'wrong' });
    assert.equal(limited.status, 429);
    assert(Number(limited.headers.get('retry-after')) > 0);
    checks++;
    const connection = await request('test_connection');
    assert.equal(connection.body.success, true);
    assert(Object.hasOwn(connection.body.data, 'site_key'));
    checks++;
    console.log(
        `PASS: ${checks} focused Auth flows; native login/session/cookie, PHP cookie format compatibility, server session required, JWT/cookie logout revocation and isolated sessions, PHP Center tickets (single use/expiry), production role, login log/IP and rate limit. Artifacts: ${directory}`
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
