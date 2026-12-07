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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-center-management-'));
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
        (await fs.readFile(path.join(fixtures, 'products.sql'), 'utf8')) +
        '\n' +
        (await fs.readFile(path.join(fixtures, 'orders.sql'), 'utf8')) +
        '\n' +
        (await fs.readFile(path.join(fixtures, 'center-management.sql'), 'utf8')).replaceAll(
            '{{HASH}}',
            hash
        );
    await admin.query(
        'CREATE DATABASE mgo_product_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE mgo_product_test;' +
            sql
    );
    await admin.query(await fs.readFile(path.join(repo, 'migrations/auth.sql'), 'utf8'));
    await admin.query(await fs.readFile(path.join(repo, 'migrations/center-auth.sql'), 'utf8'));
    process.env.ABLY_API_KEY = '';
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    let checks = 0;
    async function request(route, body, token) {
        const response = await fetch(base + '/api/center' + route, {
            method: body ? 'POST' : 'GET',
            headers: {
                Origin: 'https://center.mgood.my.id',
                Connection: 'close',
                ...(body ? { 'Content-Type': 'application/json' } : {}),
                ...(token ? { Authorization: 'Bearer ' + token } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        checks++;
        return { status: response.status, body: await response.json() };
    }
    const owner = (await request('/auth/login', { usernames: 'admin1', password: 'MgoTest123!' }))
        .body.data.token;
    const branch = (await request('/auth/login', { usernames: 'admin2', password: 'MgoTest123!' }))
        .body.data.token;
    async function ok(route, body, token = owner) {
        const result = await request(route, body, token);
        assert.equal(result.status, 200, route + ': ' + JSON.stringify(result.body));
        assert.equal(result.body.success, true, route);
        return result.body.data;
    }
    const query = '?store_id=8&start_date=2030-01-02&end_date=2030-01-02';
    function canonical(value, key = '') {
        if (Array.isArray(value)) return value.map((item) => canonical(item));
        if (value && typeof value === 'object')
            return Object.fromEntries(
                Object.entries(value).map(([key, item]) => [key, canonical(item, key)])
            );
        if (
            value !== null &&
            /(_id$|^id$|total|nominal|price|stock|saldo|transfer|expenditure|omset|cash|quantity|unit$|amount|_count|is_lunas_status)/.test(
                key
            ) &&
            typeof value !== 'boolean' &&
            Number.isFinite(Number(value))
        )
            return Number(value);
        return value;
    }
    function contains(actual, expected, label) {
        if (Array.isArray(expected)) {
            assert(Array.isArray(actual), label);
            assert.equal(actual.length, expected.length, label);
            expected.forEach((value, index) =>
                contains(actual[index], value, label + '[' + index + ']')
            );
            return;
        }
        if (expected && typeof expected === 'object') {
            for (const [key, value] of Object.entries(expected))
                contains(actual[key], value, label + '.' + key);
            return;
        }
        assert.deepEqual(actual, expected, label);
    }
    for (const module of ['users', 'stores', 'orders', 'payments', 'finance']) {
        const queryValues = { store_id: 8, start_date: '2030-01-02', end_date: '2030-01-02' };
        const phpResult = await exec(
            php,
            ['-d', 'session.save_path=' + sessions, path.join(fixtures, 'center-management.php')],
            {
                env: {
                    ...process.env,
                    MGO_CASE: JSON.stringify({ module, query: queryValues }),
                    CENTER_API_URL: base + '/api/center',
                    MGO_CENTER_TOKEN: owner,
                },
                windowsHide: true,
                timeout: 15000,
            }
        );
        const actual = await ok(
            '/' + module + (module === 'users' || module === 'stores' ? '' : query)
        );
        contains(canonical(actual), canonical(JSON.parse(phpResult.stdout)), module);
    }
    assert.equal((await ok('/users')).groupedUsers.CABANG.length, 4);
    assert.equal((await ok('/stores')).stores.length, 2);
    assert.equal((await ok('/orders' + query)).total_items, 3);
    assert.equal((await ok('/payments' + query)).total_items, 2);
    assert.equal((await ok('/finance' + query)).expenditures.length, 1);
    assert.equal((await request('/orders?store_id=14', undefined, branch)).status, 403);
    assert.equal((await request('/finance?store_id=14', undefined, branch)).status, 403);
    const user = await ok('/users', {
        store_id: 8,
        name: 'BARU',
        username: 'baru',
        initial: 'BR',
        role: 'PRODUKSI',
        password: '0',
        production_sections: 'INDOOR',
    });
    const [[newUser]] = await admin.query('SELECT * FROM users WHERE user_id=?', [user.user_id]);
    assert(await require('bcryptjs').compare('0', newUser.password));
    assert.equal(newUser.production_sections, 'INDOOR');
    await ok('/users/' + user.user_id + '/update', {
        store_id: 8,
        name: 'BARU EDIT',
        username: 'baru',
        initial: 'BR',
        role: 'PRODUKSI',
        production_sections: 'OUTDOOR',
    });
    await ok('/users/' + user.user_id + '/delete', {});
    await ok('/users/' + user.user_id + '/restore', {});
    const deny = await request('/users/3/move', { store_id: 8 }, branch);
    assert.equal(deny.status, 403);
    await ok('/users/' + user.user_id + '/move', { store_id: 14 });
    assert.equal(
        (await admin.query('SELECT store_id FROM users WHERE user_id=?', [user.user_id]))[0][0]
            .store_id,
        14
    );
    const migration = await ok('/users/migrate', {
        store_id: 8,
        source_user_id: 2,
        target_user_id: 1,
    });
    assert.equal(migration.count, 1);
    assert.equal(
        (await admin.query('SELECT user_id FROM orders WHERE order_id=102'))[0][0].user_id,
        1
    );
    const issued = await ok('/stores/8/users/1/desktop-login', {}),
        ticket = new URL(issued.url).searchParams.get('ticket');
    assert.equal(ticket.length, 64);
    const desktop = await fetch(base + '/api/?action=desktop_login', {
        method: 'POST',
        headers: { Origin: 'https://center.mgood.my.id', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket }),
    });
    assert.equal((await desktop.json()).success, true);
    const replay = await fetch(base + '/api/?action=desktop_login', {
        method: 'POST',
        headers: { Origin: 'https://center.mgood.my.id', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket }),
    });
    assert.equal((await replay.json()).success, false);
    assert((await ok('/stores/8/desktop-login', {})).url.startsWith('mgodesktop://login?ticket='));
    await ok('/stores/8/update', {
        name: 'CABANG',
        address: 'ALAMAT BARU',
        nomor: '0811',
        branch: 'PUSAT',
        email: 'store@example.test',
        owner_id: 1,
    });
    const payment = await ok('/stores/8/payments', {
        order_id: 101,
        nominal: '55000.20',
        payment_method: 'TF',
    });
    assert.equal(payment.isLunas, true);
    const paymentId = payment.payment.payment_id;
    await admin.query(
        "CREATE TRIGGER reject_payment_audit BEFORE INSERT ON activity FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Audit failure test'"
    );
    const rejected = await request(
        '/stores/8/payments/' + paymentId + '/update',
        {
            order_id: 101,
            nominal: '50000.20',
            payment_method: 'CASH',
            tanggal: '2030-01-03T12:00',
        },
        owner
    );
    assert.equal(rejected.status, 500);
    assert.equal(
        Number(
            (await admin.query('SELECT nominal FROM payment WHERE payment_id=?', [paymentId]))[0][0]
                .nominal
        ),
        55000.2
    );
    await admin.query('DROP TRIGGER reject_payment_audit');
    await ok('/stores/8/payments/' + paymentId + '/update', {
        order_id: 101,
        nominal: '50000.20',
        payment_method: 'CASH',
        tanggal: '2030-01-03T12:00',
        keterangan: 'TEST',
    });
    assert.equal(
        (await admin.query('SELECT status FROM payment WHERE payment_id=?', [paymentId]))[0][0]
            .status,
        'DP'
    );
    assert.equal(
        (await request('/stores/14/payments/' + paymentId + '/delete', { order_id: 101 }, branch))
            .status,
        403
    );
    await ok('/stores/8/payments/' + paymentId + '/delete', {
        order_id: 101,
        keterangan_hapus: 'TEST',
    });
    assert.equal(
        (
            await admin.query('SELECT COUNT(*) AS n FROM payment WHERE payment_id=?', [paymentId])
        )[0][0].n,
        0
    );
    const [[financial]] = await admin.query(
        "SELECT omset_offline,omset_online,expenditure FROM finance WHERE store_id=8 AND date='2030-01-03'"
    );
    assert.equal(Number(financial.omset_offline), 0);
    assert.equal(Number(financial.omset_online), 0);
    assert.equal(Number(financial.expenditure), 0);
    const settlement = await Promise.all(
        [1, 2].map(() =>
            request('/stores/14/payments', { order_id: 103, lunas_method: 'CASH' }, owner)
        )
    );
    assert.deepEqual(settlement.map((row) => row.status).sort(), [200, 400]);
    assert.equal(
        Number(
            (
                await admin.query('SELECT SUM(nominal) AS total FROM payment WHERE order_id=103')
            )[0][0].total
        ),
        1000
    );
    await ok('/stores/8/expenditures/1/update', {
        nominal: '100.20',
        information: 'BIAYA EDIT',
        date: '2030-01-03T08:00',
        expenditure_category_id: 2,
    });
    assert.equal(
        (
            await admin.query(
                'SELECT expenditure_category_id FROM expenditures WHERE expenditure_id=1'
            )
        )[0][0].expenditure_category_id,
        2
    );
    assert.equal(
        (await request('/stores/8/expenditures/2/delete', {}, branch)).body.success,
        false
    );
    await ok('/stores/8/expenditures/1/delete', {});
    await ok('/stores/8/income/1/update', {
        nominal: '750.10',
        information: 'EDIT',
        date: '2030-01-03T08:00',
    });
    await ok('/stores/8/income/1/delete', {});
    const overview = await ok('/stores/8/orders/101/overview');
    assert.equal(Number(overview.order.order_id), 101);
    assert.equal(Number(overview.order.store_id), 8);
    assert(Array.isArray(overview.payments));
    assert(Array.isArray(overview.categories));
    assert(overview.maklunStores.some((row) => Number(row.store_id) === 14));
    assert.equal((await request('/stores/14/orders/101/overview', null, branch)).status, 403);
    assert((await ok('/stores/options?all=1')).some((row) => Number(row.store_id) === 14));
    assert((await ok('/stores/options', null, branch)).every((row) => Number(row.store_id) === 8));
    const detail = await ok('/stores/8/orders/101');
    assert.equal(detail.order.order_id, 101);
    await ok('/stores/8/orders/101/note', { note: 'CATATAN CENTER' });
    assert.equal((await ok('/stores/8/orders/101/note')).note, 'CATATAN CENTER');
    const preview = await ok('/stores/8/order-price', {
        product_id: 212,
        quantity: 2,
        size: '-',
        finishing: '-',
    });
    assert.equal(preview.total, 6000);
    await ok('/stores/8/orders/104/items', {
        product_id: 212,
        judul: 'CASE',
        quantity: 2,
        size: '-',
        finishing: '-',
        diskon: 0,
    });
    const [[item]] = await admin.query('SELECT * FROM order_items WHERE order_id=104');
    await ok('/stores/8/order-items/' + item.order_item_id + '/update', {
        order_id: 104,
        product_id: 212,
        judul: 'CASE',
        quantity: 3,
        size: '-',
        finishing: '-',
        diskon: 0,
    });
    await ok('/stores/8/order-items/' + item.order_item_id + '/delete', { order_id: 104 });
    const beforeStock = Number(
        (await admin.query('SELECT stock FROM products WHERE product_id=212'))[0][0].stock
    );
    await ok('/stores/8/orders/104/items', {
        product_id: 212,
        judul: 'CASE',
        quantity: 2,
        size: '-',
        finishing: '-',
        diskon: 0,
    });
    await ok('/stores/8/orders/104/clear', {});
    assert.equal(
        Number((await admin.query('SELECT stock FROM products WHERE product_id=212'))[0][0].stock),
        beforeStock
    );
    await ok('/stores/8/orders/101/maklun', { order_item_id: 13, store_id: 14 });
    await admin.query('ALTER TABLE deleted_order_items DROP COLUMN product_variant_data');
    assert.equal(
        (await request('/stores/8/orders/102/delete', { keterangan_hapus: 'TEST' }, owner)).status,
        500
    );
    assert.equal(
        (await admin.query('SELECT COUNT(*) AS n FROM orders WHERE order_id=102'))[0][0].n,
        1
    );
    assert.equal(
        (await admin.query('SELECT COUNT(*) AS n FROM payment WHERE order_id=102'))[0][0].n,
        1
    );
    await admin.query('ALTER TABLE deleted_order_items ADD product_variant_data TEXT');
    await ok('/stores/8/orders/102/delete', { keterangan_hapus: 'TEST' });
    assert.equal(
        Number(
            (
                await admin.query(
                    "SELECT omset_online FROM finance WHERE store_id=8 AND date='2030-01-02'"
                )
            )[0][0].omset_online
        ),
        0
    );
    assert.equal(
        (await admin.query('SELECT COUNT(*) AS n FROM orders WHERE order_id=102'))[0][0].n,
        0
    );
    assert.equal(
        (
            await admin.query('SELECT COUNT(*) AS n FROM deleted_order_items WHERE order_id=102')
        )[0][0].n,
        1
    );
    const target = await ok('/stores', {
        name: 'NEW',
        address: 'ALAMAT',
        branch: 'CABANG',
        owner_id: user.user_id,
        email: 'new@example.test',
    });
    const invalidCopy = await request(
        '/stores/copy-catalog',
        {
            source_store_id: 8,
            target_store_id: target.store_id,
            confirmed: '1',
            password: 'MgoTest123!',
        },
        owner
    );
    assert.equal(invalidCopy.status, 400);
    assert.equal(
        (
            await admin.query('SELECT COUNT(*) AS n FROM products WHERE store_id=?', [
                target.store_id,
            ])
        )[0][0].n,
        0
    );
    assert.equal(
        (
            await admin.query('SELECT COUNT(*) AS n FROM categories WHERE store_id=?', [
                target.store_id,
            ])
        )[0][0].n,
        0
    );
    await admin.query('DELETE FROM product_package WHERE finishing_id=999');
    const copied = await ok('/stores/copy-catalog', {
        source_store_id: 8,
        target_store_id: target.store_id,
        confirmed: '1',
        password: 'MgoTest123!',
    });
    assert(copied.counts.products > 0);
    assert(copied.counts.product_variants > 0);
    assert(copied.counts.product_laser_conversion > 0);
    assert(copied.counts.product_bundles > 0);
    assert.equal(
        (
            await request(
                '/stores/copy-catalog',
                {
                    source_store_id: 8,
                    target_store_id: target.store_id,
                    confirmed: '1',
                    password: 'MgoTest123!',
                },
                owner
            )
        ).body.success,
        false
    );
    const [[copiedBundle]] = await admin.query(
        'SELECT i.*,p.store_id,v.store_id AS variant_store,l.store_id AS laser_store FROM product_bundle_items i JOIN product_bundles b ON b.id=i.bundle_id JOIN products p ON p.product_id=i.product_id LEFT JOIN product_variants v ON v.id=i.product_variant_id LEFT JOIN product_laser_conversion l ON l.id=i.laser_conversion_id WHERE b.store_id=? LIMIT 1',
        [target.store_id]
    );
    assert.equal(copiedBundle.store_id, target.store_id);
    if (copiedBundle.product_variant_id) assert.equal(copiedBundle.variant_store, target.store_id);
    if (copiedBundle.laser_conversion_id) assert.equal(copiedBundle.laser_store, target.store_id);
    const [mappedFinishings] = await admin.query(
        'SELECT finishing_ids FROM products WHERE store_id=?',
        [target.store_id]
    );
    const targetFinishingIds = new Set(
        (
            await admin.query('SELECT finishing_id FROM finishings WHERE store_id=?', [
                target.store_id,
            ])
        )[0].map((row) => row.finishing_id)
    );
    for (const row of mappedFinishings)
        assert(JSON.parse(row.finishing_ids).every((id) => targetFinishingIds.has(id)));
    assert(
        (
            await admin.query(
                'SELECT COUNT(*) AS n FROM product_variant_components c JOIN product_variants v ON v.id=c.variant_id JOIN production_components p ON p.id=c.component_id AND p.store_id=v.store_id WHERE v.store_id=?',
                [target.store_id]
            )
        )[0][0].n > 0
    );
    await admin.query("INSERT INTO administrator_permissions VALUES(2,'migrate_user',0)");
    assert.equal(
        (
            await request(
                '/users/migrate',
                { store_id: 8, source_user_id: 1, target_user_id: 2 },
                branch
            )
        ).status,
        403
    );
    console.log(
        'PASS: ' +
            checks +
            ' Center management checks; users/migration, stores/catalog/full references, desktop tickets, orders/items/archive/stock, payments/finance/activity/notifications, branch isolation and permissions. Artifacts: ' +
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
