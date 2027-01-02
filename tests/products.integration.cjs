// Menjalankan MariaDB sementara; tidak pernah memakai koneksi database production.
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
const repo = path.resolve(__dirname, '..');
const fixtures = path.join(__dirname, 'fixtures');
const bin = process.env.MGO_TEST_MYSQL_BIN || 'C:/xampp/mysql/bin';
const php = process.env.MGO_TEST_PHP || 'C:/xampp/php/php.exe';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let daemon, admin, pool, server;

(async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-products-integration-'));
    const datadir = path.join(directory, 'database');
    const listener = net.createServer();
    await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const port = listener.address().port;
    await new Promise((resolve) => listener.close(resolve));
    const password = crypto.randomBytes(16).toString('hex');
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
    assert(admin, 'MariaDB isolated instance started');
    const upload = path.join(directory, 'node-upload'),
        phpUpload = path.join(directory, 'php-upload'),
        sessions = path.join(directory, 'sessions');
    await fs.mkdir(sessions);
    Object.assign(process.env, {
        MGO_PRODUCT_TEST: '1',
        DB_HOST: '127.0.0.1',
        DB_PORT: String(port),
        DB_USER: 'root',
        DB_PASS: password,
        DB_NAME: 'mgo_product_test',
        ENCRYPTION_KEY: 'php-key-short-for-parity',
        JWT_SECRET: 'integration-only-secret',
        BASE_PATH_UPLOAD: upload,
        PHP_SESSION_PATH: sessions,
        MGO_PHP_TEST_UPLOAD: phpUpload,
        MGO_PHP_SOURCE: process.env.MGO_PHP_SOURCE || path.resolve(repo, '../MgoAll/admin'),
    });

    const sql = await fs.readFile(path.join(fixtures, 'products.sql'), 'utf8');
    const marker = { products_updated_at: 2000000000, notifications_updated_at: 123 };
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
    await reset();
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function phpCase(config) {
        const result = await exec(php, [path.join(fixtures, 'products.php')], {
            env: { ...process.env, MGO_CASE: JSON.stringify(config) },
            windowsHide: true,
            timeout: 15000,
        });
        return JSON.parse(result.stdout);
    }
    const credentials = await phpCase({ mode: 'cookies' });
    credentials.header +=
        '; mgo_api_token=' +
        require('./fixtures/nativeAuth.cjs').signToken({ user_id: 1, store_id: 8, role: 'ADMIN' });
    const values = [
        '7000.20',
        '0',
        '-1.2500',
        true,
        [],
        null,
        1.005,
        0.615,
        1e-7,
        '9999999999999.99',
        '1.234',
        '',
        '1e3',
    ];
    const helpers = await phpCase({ mode: 'helpers', values });
    const money = require('../src/utils/money'),
        stock = require('../src/utils/productStock'),
        prices = require('../src/utils/productPrices');
    assert.deepEqual(
        values.map((value) => money.moneyCents(value)?.toString() ?? null),
        helpers.cents
    );
    assert.deepEqual(values.map(stock.productStockValue), helpers.stock);
    assert.deepEqual(
        values.map((value) => prices.productPriceValues({ price: value })),
        helpers.price
    );
    async function request(path, method, query = {}, body, cookie = credentials.header) {
        const response = await fetch(base + path + '?' + new URLSearchParams(query), {
            method,
            headers: {
                Origin: 'http://localhost:5173',
                Connection: 'close',
                ...(cookie ? { Cookie: cookie } : {}),
                ...(body ? { 'Content-Type': 'application/json' } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(10000),
        });
        return { status: response.status, headers: response.headers, body: await response.json() };
    }
    const actions = {
        products: 'index',
        products_by_category: 'getProductByCategory',
        categories: 'getCategory',
        finishings: 'getFinishing',
        finishing_by_category: 'getFinishingByCategory',
        pagination_products: 'getProductByPagination',
        search_order_products: 'searchOrderProducts',
        product_variants: 'getProductVariants',
        product_finishing_prices: 'getProductFinishingPrices',
        product_laser_conversions: 'getProductLaserConversions',
        product_bundles: 'getProductBundles',
    };
    let checks = 0;
    const cases = [
        ['/api/products', 'products', {}],
        ['/api/products', 'products', { unit_schema: 4 }],
        ['/api/products/by-category', 'products_by_category', { category_id: 210 }],
        ['/api/products/by-category', 'products_by_category', { category_id: 210, unit_schema: 2 }],
        ['/api/products/by-category', 'products_by_category', { category_id: 210, unit_schema: 4 }],
        ['/api/categories', 'categories', {}],
        ['/api/finishings', 'finishings', {}],
        ['/api/finishings', 'finishings', { unit_schema: 4 }],
        ['/api/finishings/by-category', 'finishing_by_category', { category_id: 81 }],
        ['/api/finishings/by-category', 'finishing_by_category', { product_id: 211, order_item_id: 2 }],
        ['/api/products/page', 'pagination_products', {}],
        ['/api/products/page', 'pagination_products', { category_id: 210, limit: 2, page: 2 }],
        ['/api/products/page', 'pagination_products', { search: '2 cm' }],
        ['/api/products/page', 'pagination_products', { search: 'NO MATCH' }],
        ['/api/products/search', 'search_order_products', { search: 'lanyard 2 cm' }],
        ['/api/products/search', 'search_order_products', { search: 'a' }],
        ['/api/products/variants', 'product_variants', { product_id: 210 }],
        ['/api/products/variants', 'product_variants', { product_id: 90 }],
        ['/api/products/finishing-prices', 'product_finishing_prices', {}],
        ['/api/products/finishing-prices', 'product_finishing_prices', { category_id: 82 }],
        ['/api/products/laser-conversions', 'product_laser_conversions', {}],
        ['/api/products/laser-conversions', 'product_laser_conversions', { category_id: 211 }],
        ['/api/products/bundles', 'product_bundles', {}],
    ];
    for (const [endpoint, action, query] of cases) {
        const actual = await request(endpoint, 'GET', query),
            expected = await phpCase({ handler: actions[action], query });
        assert.equal(actual.status, 200, action);
        assert.deepEqual(actual.body, expected, action + ' ' + JSON.stringify(query));
        assert.equal(actual.headers.get('x-mgo-store-id'), '8');
        assert.equal(actual.headers.get('x-mgo-notifications-version'), '123');
        checks++;
    }
    const writes = [
        [
            'create_product',
            'createProduct',
            {
                category_id: 210,
                name: 'TEST CREATE',
                price: '7000.20',
                unit_type: 'PCS',
                track_stock: '0',
            },
        ],
        [
            'update_product',
            'updateProduct',
            {
                product_id: 212,
                category_id: 200,
                name: 'CASE UPDATE',
                price: '3500.20',
                unit_type: 'PCS',
                track_stock: '1',
            },
        ],
        ['delete_product', 'deleteProduct', { product_id: 213 }],
        ['update_stock_product', 'updateStock', { product_id: 212, quantity: '25.1250' }],
        [
            'create_finishing',
            'createFinishing',
            { category_id: 81, name: 'FINISH TEST', price: '1000.20', unit_type: '~' },
        ],
        [
            'update_finishing',
            'updateFinishing',
            {
                finishing_id: 103,
                category_id: 81,
                name: 'LEPAS UPDATE',
                price: '1500.20',
                unit_type: 'M',
                track_stock: '0',
            },
        ],
        ['delete_finishing', 'deleteFinishing', { finishing_id: 103 }],
        ['delete_finishing', 'deleteFinishing', { finishing_id: 100 }],
        [
            'update_stock_finishing',
            'updateStockFinishing',
            { finishing_id: 103, quantity: '-1.2500' },
        ],
        [
            'create_product',
            'createProduct',
            { category_id: 210, name: 'INVALID', price: '1.234', unit_type: 'PCS' },
        ],
        ['update_stock_product', 'updateStock', { product_id: 212, quantity: '2.12345' }],
    ];
    const tables = [
        'products',
        'finishings',
        'order_items',
        'product_package',
        'product_laser_conversion',
    ];
    async function state() {
        const result = {};
        for (const table of tables) {
            const [rows] = await admin.query('SELECT * FROM ' + table);
            result[table] = rows;
        }
        return result;
    }
    for (const [action, handler, body] of writes) {
        await reset();
        const method =
            action.startsWith('create') ? 'POST' : action.startsWith('delete') ? 'DELETE' : 'PUT';
        const isFinishing = action.endsWith('finishing');
        const id = body.product_id ?? body.finishing_id;
        const endpoint =
            action === 'create_product'
                ? '/api/products'
                : action === 'create_finishing'
                  ? '/api/finishings'
                  : isFinishing
                    ? `/api/finishings/${id}${action.startsWith('update_stock') ? '/stock' : ''}`
                    : `/api/products/${id}${action.startsWith('update_stock') ? '/stock' : ''}`;
        const actual = await request(endpoint, method, {}, body),
            actualState = await state();
        const actualCache = JSON.parse(
            await fs.readFile(path.join(upload, 'temp/dataset/store_8.json'))
        );
        await reset();
        const expected = await phpCase({ handler, body, method: 'POST' }),
            expectedState = await state();
        const expectedCache = JSON.parse(
            await fs.readFile(path.join(phpUpload, 'temp/dataset/store_8.json'))
        );
        assert.equal(actual.status, 200);
        assert.deepEqual(actual.body, expected, action);
        assert.deepEqual(actualState, expectedState, action + ' database');
        assert.deepEqual(actualCache, expectedCache, action + ' cache');
        checks++;
    }
    await reset();
    assert.deepEqual((await request('/api/products/by-category', 'GET', { category_id: 14 })).body.data, []);
    assert.equal((await request('/api/products', 'GET', {}, undefined, '')).status, 401);
    assert.equal(
        (
            await request(
                '/api/products',
                'GET',
                {},
                undefined,
                credentials.header
                    .split('; ')
                    .filter((value) => !value.startsWith('mgo_api_token='))
                    .join('; ')
                    .replace('user_auth_sig=', 'user_auth_sig=0')
            )
        ).status,
        401
    );
    const sid = crypto.randomBytes(16).toString('hex');
    await fs.writeFile(path.join(sessions, 'sess_' + sid), credentials.session);
    assert.equal((await request('/api/products', 'GET', {}, undefined, 'PHPSESSID=' + sid)).status, 401);
    await admin.query('UPDATE users SET store_id=14 WHERE user_id=1');
    assert.equal((await request('/api/products', 'GET')).status, 401);
    await reset();
    const { signToken } = require('./fixtures/nativeAuth.cjs');
    const userToken = signToken({ user_id: 2, store_id: 8, role: 'USER' });
    const denied = await fetch(base + '/api/products', {
        method: 'POST',
        headers: {
            Origin: 'http://localhost:5173',
            Authorization: 'Bearer ' + userToken,
            'Content-Type': 'application/json',
            Connection: 'close',
        },
        body: JSON.stringify({ name: 'DENIED' }),
    });
    assert.equal(denied.status, 403);
    const adminToken = signToken({ user_id: 1, store_id: 8, role: 'ADMIN' });
    const alias = await fetch(base + '/api/products?unit_schema=4', {
        headers: {
            Origin: 'http://localhost:5173',
            Authorization: 'Bearer ' + adminToken,
            Connection: 'close',
        },
    });
    assert.equal(alias.status, 200);
    const multipart = new FormData();
    multipart.set('finishing_id', '103');
    multipart.set('quantity', '3.1250');
    const posted = await fetch(base + '/api/finishings/103/stock', {
        method: 'PUT',
        headers: {
            Origin: 'http://localhost:5173',
            Cookie: credentials.header,
            Connection: 'close',
        },
        body: multipart,
    });
    assert.equal((await posted.json()).success, true);
    await reset();
    const cache = require('../src/utils/cacheHelpers');

    cache.updateStoreCache(8, ['products', 'finishings']);
    const shared = JSON.parse(await fs.readFile(path.join(upload, 'temp/dataset/store_8.json')));
    assert.equal(shared.products_updated_at, 2000000001);
    assert.equal(shared.finishings_updated_at, 2000000001);
    // Fallback: setiap request mengecek metadata sendiri; tidak perlu restart setelah migrasi skema.
    await admin.query(
        'DROP TABLE product_variant_price_tiers; DROP TABLE product_promotions; DROP TABLE global_product_variants; DROP TABLE global_finishings; DROP TABLE product_bundle_items; DROP TABLE product_bundles; DROP TABLE production_components; ALTER TABLE products DROP finishing_ids; ALTER TABLE finishings DROP track_stock;'
    );
    for (const [action, endpoint] of [
        ['pagination_products', '/api/products/page'],
        ['product_variants', '/api/products/variants'],
        ['product_finishing_prices', '/api/products/finishing-prices'],
        ['product_laser_conversions', '/api/products/laser-conversions'],
        ['product_bundles', '/api/products/bundles'],
        ['finishings', '/api/finishings'],
    ]) {
        const query = action === 'product_variants' ? { product_id: 210 } : {};
        const actual = await request(endpoint, 'GET', query),
            expected = await phpCase({ handler: actions[action], query });
        assert.deepEqual(actual.body, expected, 'legacy ' + action);
        checks++;
    }
    await reset();
    await admin.query(
        `INSERT INTO deleted_order_items VALUES(1,8,'-',JSON_OBJECT('standalone_finishing',JSON_OBJECT('id',103)));`
    );
    const snapshotDeletion = await request('/api/finishings/103', 'DELETE', {}, {
        finishing_id: 103,
    });
    assert.equal(snapshotDeletion.body.success, false);
    assert(snapshotDeletion.body.message.includes('item arsip order'));
    for (const action of Object.keys(require('../src/routes/ProductRoutes')))
        assert(
            action in actions || writes.some((row) => row[0] === action),
            'Uncovered action ' + action
        );
    console.log(
        `PASS: ${checks} PHP/Express read/write comparisons across all 19 actions, database effects, cache, real PHP cookies/session files, store changes and permissions. Artifacts: ${directory}`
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
