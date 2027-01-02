// Membandingkan dua implementasi dengan database XAMPP yang sama; seluruh transaksi hanya membaca.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { execFile } = require('node:child_process');
const exec = require('node:util').promisify(execFile);
let pool, server, connection;
(async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-meter-local-'));
    Object.assign(process.env, {
        MGO_METER_LOCAL_TEST: '1',
        JWT_SECRET: 'local-meter-integration-only',
        ENCRYPTION_KEY: 'local-meter-integration-only',
        BASE_PATH_UPLOAD: directory,
        MGO_PHP_SOURCE: process.env.MGO_PHP_SOURCE || path.resolve(__dirname, '../../MgoAll/admin'),
    });
    const env = require('../src/config/env');
    assert(
        ['localhost', '127.0.0.1', '::1'].includes(env.db.host) && env.db.name === 'db_lokal',
        'Pengujian hanya di db_lokal lokal sesuai .env'
    );
    pool = require('../src/config/db');
    connection = await pool.getConnection();
    await connection.query('SET SESSION TRANSACTION READ ONLY');
    await connection.beginTransaction();
    const db = {
        query: (sql, values) =>
            connection.query(typeof sql === 'string' ? { sql, dateStrings: true } : sql, values),
    };
    const app = require('../src/app'),
        token = require('../src/utils/jwt').signToken;
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const routes = {
        meter_outdoor: 'getOutdoor',
        meter_indoor: 'getIndoor',
        meter_jersey: 'getJersey',
        meter_pakaian: 'getPakaian',
        meter_components: 'getComponents',
        meter_akrilik: 'getAkrilik',
        meter_laser: 'getLaser',
        meter_sublim: 'getSublim',
        meter_mercendise_akrilik: 'getMercendiseAkrilik',
        meter_dtf: 'getDtf',
        meter_cetakan: 'getCetakan',
        meter_pelengkap: 'getPelengkap',
        meter_bahan_sublim: 'getBahanSublim',
        meter_finishing_jersey: 'getFinishingJersey',
        meter_finishing_pakaian: 'getFinishingPakaian',
    };
    const paths = {
        meter_outdoor: '/api/meters/outdoor',
        meter_indoor: '/api/meters/indoor',
        meter_jersey: '/api/meters/jersey',
        meter_pakaian: '/api/meters/pakaian',
        meter_components: '/api/meters/components',
        meter_akrilik: '/api/meters/akrilik',
        meter_laser: '/api/meters/laser',
        meter_sublim: '/api/meters/sublim',
        meter_mercendise_akrilik: '/api/meters/merchandise-akrilik',
        meter_dtf: '/api/meters/dtf',
        meter_cetakan: '/api/meters/cetakan',
        meter_pelengkap: '/api/meters/pelengkap',
        meter_bahan_sublim: '/api/meters/bahan-sublim',
        meter_finishing_jersey: '/api/meters/finishings/jersey',
        meter_finishing_pakaian: '/api/meters/finishings/pakaian',
    };
    async function phpCase(config) {
        const result = await exec(
            process.env.MGO_TEST_PHP || 'C:/xampp/php/php.exe',
            [path.join(__dirname, 'fixtures/meters.local.php')],
            {
                env: {
                    ...process.env,
                    DB_HOST: env.db.host,
                    DB_PORT: String(env.db.port),
                    DB_USER: env.db.user,
                    DB_PASS: env.db.password,
                    DB_NAME: env.db.name,
                    MGO_CASE: JSON.stringify(config),
                },
                windowsHide: true,
                timeout: 120000,
                maxBuffer: 32 * 1024 * 1024,
            }
        );
        return JSON.parse(result.stdout);
    }
    async function request(path, method, query, user) {
        const response = await fetch(base + path + '?' + new URLSearchParams(query), {
            method,
            headers: {
                Connection: 'close',
                ...(user ? { Authorization: 'Bearer ' + token(user) } : {}),
            },
            signal: AbortSignal.timeout(120000),
        });
        return { status: response.status, body: await response.json() };
    }
    function compare(actual, expected, label) {
        if (typeof actual === 'number' && typeof expected === 'number') {
            assert(
                Math.abs(actual - expected) <=
                    1e-8 + Math.max(Math.abs(actual), Math.abs(expected)) * 1e-12,
                label + ': ' + actual + ' != ' + expected
            );
            return;
        }
        if (
            actual !== null &&
            expected !== null &&
            typeof actual === 'object' &&
            typeof expected === 'object'
        ) {
            assert.equal(Array.isArray(actual), Array.isArray(expected), label + ' array/object');
            assert.deepEqual(
                Object.keys(actual).sort(),
                Object.keys(expected).sort(),
                label + ' keys'
            );
            for (const key of Object.keys(expected))
                compare(actual[key], expected[key], label + '.' + key);
            return;
        }
        assert.deepEqual(actual, expected, label);
    }
    const [stores] = await db.query(
        'SELECT store_id,MAX(date) AS latest,COUNT(*) AS total FROM orders WHERE store_id IN(5,25,14,8) GROUP BY store_id ORDER BY store_id'
    );
    assert(stores.length, 'Ada data order lokal untuk perbandingan');
    let checks = 0;
    const helperClasses = {
        ProductVariantController: require('../src/controllers/ProductVariantController').create(db),
        ProductBundleController: require('../src/controllers/ProductBundleController').create(db),
    };
    for (const store of stores) {
        const [[user]] = await db.query(
            'SELECT user_id,store_id,role FROM users WHERE store_id=? AND is_deleted=0 ORDER BY user_id LIMIT 1',
            [store.store_id]
        );
        assert(user, 'Pengguna aktif tersedia');
        const latest = store.latest.slice(0, 10),
            first = new Date(latest + 'T00:00:00Z');
        first.setUTCDate(first.getUTCDate() - 2);
        const intervals = [
            { start_date: first.toISOString().slice(0, 10), end_date: latest },
            { start_date: '2000-01-01', end_date: '2000-01-02' },
            {},
        ];
        for (const query of intervals) {
            for (const [action, handler] of Object.entries(routes)) {
                const actual = await request(paths[action], 'GET', query, user);
                assert.equal(actual.status, 200, action + ': ' + JSON.stringify(actual.body));
                assert.equal(actual.body.success, true);
                const expected = await phpCase({ store: store.store_id, handler, query });
                compare(actual.body.data, expected, 'store ' + store.store_id + ' ' + action);
                checks++;
            }
            console.log(
                'Lulus store ' +
                    store.store_id +
                    ' ' +
                    (query.start_date || 'hari ini') +
                    ' - ' +
                    (query.end_date || 'hari ini') +
                    ' (15 endpoint)'
            );
        }
        const start = first.toISOString().slice(0, 10) + ' 00:00:00',
            end = latest + ' 23:59:59';
        for (const [className, method, extra] of [
            ['ProductVariantController', 'productionRows', []],
            ['ProductVariantController', 'productionRows', [['TEKSTIL'], true]],
            ['ProductVariantController', 'productionRows', [['PELENGKAP'], true, ['PCS', '~']]],
            ['ProductBundleController', 'orderItems', []],
            ['ProductBundleController', 'quantityRows', []],
            ['ProductBundleController', 'laserRows', []],
        ]) {
            const args = [store.store_id, start, end, ...extra],
                actual = await helperClasses[className][method](...args),
                expected = await phpCase({
                    mode: 'helper',
                    store: store.store_id,
                    class: className,
                    method,
                    args,
                });
            compare(actual, expected, className + '.' + method);
            checks++;
        }
        const args = [store.store_id, start, end],
            expected = await phpCase({
                store: store.store_id,
                handler: 'getOrderIds',
                query: intervals[0],
            });
        compare(
            await require('../src/models/Order').getOrderIdsByIntervalDate(...args, db),
            expected,
            'getOrderIds'
        );
        checks++;
    }
    const Laser = helperClasses.ProductLaserConversionController;
    for (const [quantity, product_quantity, print_quantity] of [
        [12, 25, 2],
        [25, 25, 2],
        [26, 25, 2],
        [1, 2, 7],
        [2, 2, 7],
        [1, 2, 13],
        [2, 2, 13],
        [0, 25, 2],
        [-1, 25, 2],
    ]) {
        const args = [quantity, { product_quantity, print_quantity }],
            expected = await phpCase({
                mode: 'static',
                store: stores[0].store_id,
                class: 'ProductLaserConversionController',
                method: 'printQuantity',
                args,
            });
        compare(Laser.printQuantity(...args), expected, 'printQuantity');
        checks++;
    }
    assert.deepEqual(
        Object.keys(require('../src/routes/MeterRoutes')).sort(),
        Object.keys(routes).sort()
    );
    assert.equal((await request('/api/meters/merchandise-akrilik', 'GET', {})).status, 404);
    assert.equal((await request('/api/meters/dtf', 'GET', {})).status, 401);
    console.log(
        'PASS: ' +
            checks +
            ' PHP/Express Meter comparisons on local db_lokal; 15 endpoints, 4 stores, aliases, variants/components, bundles, laser ratios. All DB transactions READ ONLY. Artifacts: ' +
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
        if (connection) {
            await connection.rollback();
            connection.release();
        }
        if (pool) await pool.end();
    });
