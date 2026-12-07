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
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-center-catalog-'));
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
    await admin.query(`ALTER TABLE categories ADD created_at DATETIME,ADD updated_at DATETIME;
        CREATE TABLE product_creation_logs(id INT PRIMARY KEY AUTO_INCREMENT,product_id INT,administrator_id INT);
        INSERT INTO notification_types VALUES(9,'PRODUCT_CREATE');
        ALTER TABLE product_variants MODIFY combination_key VARCHAR(64),ADD UNIQUE KEY variant_key(store_id,product_id,combination_key);
        ALTER TABLE product_laser_conversion ADD UNIQUE KEY laser_key(store_id,product_id,laser_product_id,size(64),finishing_ids(255));`);
    process.env.ABLY_API_KEY = '';
    const app = require('../src/app');
    pool = require('../src/config/db');
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    let checks = 0;
    let owner;
    async function request(route, body, token = owner) {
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
    owner = (await request('/auth/login', { usernames: 'admin1', password: 'MgoTest123!' })).body
        .data.token;
    assert.equal(Number((await ok('/context?product_id=210')).store_id), 8);
    assert.equal((await request('/context?product_id=1%20OR%201=1', null, owner)).status, 400);
    const branch = (await request('/auth/login', { usernames: 'admin2', password: 'MgoTest123!' }))
        .body.data.token;
    async function ok(route, body, token = owner) {
        const result = await request(route, body, token);
        assert.equal(result.status, 200, route + ': ' + JSON.stringify(result.body));
        assert.equal(result.body.success, true, route);
        return result.body.data;
    }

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
    // Compare catalog payloads with the PHP controller against the same isolated rows.
    for (const module of [
        'products',
        'product-variants',
        'package-prices',
        'laser-conversions',
        'product-bundles',
    ]) {
        const query = {
            store_id: 8,
            ...(module === 'product-variants' ? { product_id: 210 } : {}),
        };
        const phpResult = await exec(
            php,
            ['-d', 'session.save_path=' + sessions, path.join(fixtures, 'center-catalog.php')],
            {
                env: {
                    ...process.env,
                    MGO_CASE: JSON.stringify({ module, query }),
                    CENTER_API_URL: base + '/api/center',
                    MGO_CENTER_TOKEN: owner,
                },
                windowsHide: true,
                timeout: 15000,
            }
        );
        const expected = canonical(JSON.parse(phpResult.stdout)),
            actual = canonical(await ok('/' + module + '?' + new URLSearchParams(query)));
        const keys =
            module === 'products'
                ? ['products', 'finishings', 'categories', 'total_items', 'current_store_id']
                : module === 'product-variants'
                  ? ['variants', 'product', 'optionsVersion', 'optionChoices', 'ready']
                  : module === 'package-prices'
                    ? ['rules', 'ready']
                    : module === 'laser-conversions'
                      ? ['rules', 'productFinishings', 'ready', 'materialsReady']
                      : ['ready', 'bundles'];
        for (const key of keys) {
            if (Array.isArray(expected[key])) {
                // IDs determine row identity; display ordering is checked separately where required.
                const identity = (r) => r.id ?? r.product_id ?? r.finishing_id ?? r.category_id;
                const sort = (rows) =>
                    [...rows].sort((a, b) => Number(identity(a)) - Number(identity(b)));
                contains(sort(actual[key]), sort(expected[key]), module + '.' + key);
            } else contains(actual[key], expected[key], module + '.' + key);
        }
    }
    const branchPath = '/stores/8';
    const row = async (sql, params = []) => (await admin.query(sql, params))[0][0];
    for (const route of [
        '/products',
        '/product-variants',
        '/package-prices',
        '/laser-conversions',
        '/product-bundles',
    ]) {
        await ok(route + '?store_id=8');
        assert.equal((await request(route + '?store_id=14', undefined, branch)).status, 403);
    }
    const initial = await ok('/products?store_id=8&search=2%20cm');
    assert(initial.products.some((p) => p.product_id === 210));
    assert.equal(
        (await ok('/products?store_id=8&search=%27%20OR%201%3D1%20--')).products.length,
        0
    );
    const cat = await ok(branchPath + '/categories', { name: 'TEST KATEGORI' });
    assert.equal(
        (await request(branchPath + '/categories', { name: 'test kategori' }, owner)).status,
        400
    );
    const create = async (name, category = cat.id, price = 7000, unit = 'PCS', stock = 10) =>
        ok(branchPath + '/products', {
            name,
            category_id: category,
            price,
            unit_type: unit,
            stock,
            track_stock: '1',
        });
    const product = await create('PRODUK TEST');
    assert.equal(
        Number((await row('SELECT price FROM products WHERE product_id=?', [product.id])).price),
        7000
    );
    assert.equal(
        (
            await row('SELECT administrator_id FROM product_creation_logs WHERE product_id=?', [
                product.id,
            ])
        ).administrator_id,
        1
    );
    assert.equal((await request(branchPath + '/categories/' + cat.id + '/delete', {})).status, 400);
    await ok(branchPath + '/products/' + product.id + '/update', {
        name: 'PRODUK EDIT',
        category_id: cat.id,
        price: '7000.20',
        unit_type: 'PCS',
        stock: '2.1250',
        track_stock: '0',
    });
    assert.equal(
        (await row('SELECT track_stock FROM products WHERE product_id=?', [product.id]))
            .track_stock,
        0
    );
    assert.equal(
        (await request('/stores/14/products/' + product.id + '/update', { name: 'CURANG' }, branch))
            .status,
        403
    );
    const second = await create('PRODUK KEDUA');
    await ok(branchPath + '/products/bulk-category', {
        product_ids: [product.id, second.id],
        category_id: 210,
    });
    const f = await ok(branchPath + '/finishings', {
        name: 'FINISHING TEST',
        category_id: cat.id,
        price: 1000,
        stock: 10,
        unit_type: 'PCS',
    });
    await ok(branchPath + '/products/' + product.id + '/finishings', {
        finishing_ids: [f.id, 101],
    });
    assert.equal(
        (
            await request(branchPath + '/products/' + product.id + '/finishings', {
                finishing_ids: [900],
            })
        ).status,
        400
    );
    const vdata = {
        product_id: product.id,
        command: 'save',
        option_name: ['kualitas', 'pilihan'],
        option_value: ['premium', 'atasan'],
        price: '8000.20',
        component_name: ['PRODUK PREMIUM ATASAN'],
        component_quantity: [1],
    };
    const v = await ok(branchPath + '/product-variants', vdata);
    const page = await ok('/product-variants?store_id=8&product_id=' + product.id);
    assert.equal(page.variants[0].label, 'PREMIUM / ATASAN');
    assert.equal(Number(page.variants[0].price), 8000.2);
    assert.equal(page.variants[0].components[0].quantity, 1);
    assert.equal((await request(branchPath + '/product-variants', vdata)).status, 400);
    const v2 = await ok(branchPath + '/product-variants', {
        ...vdata,
        option_value: ['MEDIUM', 'ATASAN'],
        component_name: ['PRODUK MEDIUM ATASAN'],
    });
    assert.equal(
        (
            await request(branchPath + '/product-variants', {
                ...vdata,
                product_id: second.id,
                variant_id: v.id,
            })
        ).status,
        400
    );
    assert.equal(
        (
            await request(branchPath + '/product-variants', {
                ...vdata,
                command: 'configure_options',
                options_version: page.optionsVersion,
                group_original: ['KUALITAS', 'PILIHAN'],
                option_name: ['KUALITAS', 'PILIHAN'],
                option_value: ['', ''],
            })
        ).status,
        400
    );
    const fresh = await ok('/product-variants?store_id=8&product_id=' + product.id);
    await ok(branchPath + '/product-variants', {
        product_id: product.id,
        command: 'configure_options',
        options_version: fresh.optionsVersion,
        group_original: ['KUALITAS', 'PILIHAN', ''],
        option_name: ['KUALITAS', 'PILIHAN', 'MODEL'],
        option_value: ['', '', 'REGULER'],
    });
    const configured = await ok('/product-variants?store_id=8&product_id=' + product.id);
    assert.equal(configured.variants[0].options.MODEL, 'REGULER');
    const componentId = configured.variants[0].components[0].component_id;
    await ok(branchPath + '/production-components', {
        component_id: componentId,
        name: 'METERAN BARU',
    });
    assert.equal(
        (await row('SELECT name FROM production_components WHERE id=?', [componentId])).name,
        'METERAN BARU'
    );
    await admin.query(
        `INSERT INTO order_items(store_id,order_id,product_id,judul,finishing,size,quantity,unit,amount,product_variant_id,product_variant_data) VALUES(8,104,?,'PRODUK','-','-',2,8000.20,16000.40,?,?)`,
        [
            product.id,
            v.id,
            JSON.stringify({
                components: [{ component_id: componentId, name: 'METERAN BARU', quantity: 1 }],
                category: 'TEKSTIL',
                unit_type: 'PCS',
            }),
        ]
    );
    const item = await row('SELECT * FROM order_items WHERE order_id=104');
    const migrated = await ok(branchPath + '/products/migrate', {
        source_product_id: product.id,
        source_variant_id: v.id,
        target_product_id: second.id,
        target_variant_id: 0,
    });
    assert.equal(migrated.migrated, 1);
    const after = await row('SELECT * FROM order_items WHERE order_item_id=?', [
        item.order_item_id,
    ]);
    assert.equal(after.product_id, second.id);
    assert.equal(after.product_variant_id, null);
    assert.equal(after.unit, item.unit);
    assert.equal(after.amount, item.amount);
    assert.deepEqual(
        (await ok(branchPath + '/products/bulk-delete', { product_ids: [product.id, second.id] }))
            .skipped,
        1
    );
    assert(!(await row('SELECT * FROM products WHERE product_id=?', [product.id])));
    const price = await ok(branchPath + '/package-prices', {
        command: 'add',
        product_id: 80,
        finishing_id: f.id,
        panjang: 1,
        lebar: 2,
        price: '12345.20',
    });
    assert(
        JSON.parse(
            (await row('SELECT finishing_ids FROM products WHERE product_id=80')).finishing_ids
        ).includes(f.id)
    );
    assert.equal(
        (
            await request(branchPath + '/package-prices', {
                command: 'add',
                product_id: 80,
                finishing_id: f.id,
                panjang: 1,
                lebar: 2,
                price: 100,
            })
        ).status,
        400
    );
    await ok(branchPath + '/package-prices', {
        command: 'update',
        id: price.id,
        finishing_id: 102,
        price: 9999,
    });
    await ok(branchPath + '/package-prices', { command: 'delete', id: price.id });
    assert.equal(
        (await row('SELECT unit FROM order_items WHERE order_item_id=10')).unit,
        '65000.00'
    );
    const laser = await ok(branchPath + '/laser-conversions', {
        command: 'save',
        product_id: 211,
        laser_product_id: 82,
        product_quantity: 25,
        print_quantity: 2,
        size: 'BARU',
        finishing_ids: [101],
        price: 7000,
    });
    assert.equal(
        require('../src/controllers/ProductLaserConversionController').printQuantity(26, {
            product_quantity: 25,
            print_quantity: 2,
        }),
        3
    );
    assert.equal(
        (
            await request(branchPath + '/laser-conversions', {
                product_id: 211,
                laser_product_id: 82,
                product_quantity: 25,
                print_quantity: 2,
                size: 'LAIN',
                finishing_ids: [900],
                price: 7000,
            })
        ).status,
        400
    );
    const bundle = await ok(branchPath + '/product-bundles', {
        product_id: 202,
        price: 20000.2,
        items: [
            { product_id: 210, product_variant_id: 2100, quantity: 1 },
            { product_id: 211, laser_conversion_id: laser.id, quantity: 1 },
        ],
    });
    assert.equal(
        (await row('SELECT price FROM products WHERE product_id=202')).price,
        '20000.2000'
    );
    await ok(branchPath + '/product-bundles/' + bundle.id + '/delete', {});
    assert(await row('SELECT * FROM products WHERE product_id=202'));
    assert.equal(
        (
            await request(branchPath + '/product-bundles', {
                product_id: 203,
                price: 20000,
                items: [
                    { product_id: 212, quantity: 1 },
                    { product_id: 213, product_variant_id: 2130, quantity: 1 },
                ],
            })
        ).status,
        400
    );
    // Copy an entire bundle graph, preserve existing destination prices and stock on repeat.
    const copied = await ok(branchPath + '/products/copy', {
        product_ids: [200],
        target_store_ids: [14],
    });
    assert.equal(copied.bundles, 1);
    const target = await row("SELECT * FROM products WHERE store_id=14 AND name='LANYARD'");
    assert.equal(Number(target.stock), 0);
    const targetBundle = await row(
        "SELECT * FROM product_bundles WHERE store_id=14 AND product_id=(SELECT product_id FROM products WHERE store_id=14 AND name='PAKET LANYARD + ID CARD')"
    );
    assert.equal(
        (
            await row('SELECT COUNT(*) n FROM product_bundle_items WHERE bundle_id=?', [
                targetBundle.id,
            ])
        ).n,
        2
    );
    await admin.query('UPDATE products SET price=123,stock=456 WHERE product_id=?', [
        target.product_id,
    ]);
    await ok(branchPath + '/products/copy', { product_ids: [200], target_store_ids: [14] });
    const preserved = await row('SELECT * FROM products WHERE product_id=?', [target.product_id]);
    assert.equal(Number(preserved.price), 123);
    assert.equal(Number(preserved.stock), 456);
    assert.equal(
        (
            await request(
                branchPath + '/products/copy',
                { product_ids: [200], target_store_ids: [14] },
                branch
            )
        ).status,
        403
    );
    await ok(branchPath + '/finishings/copy', { finishing_ids: [f.id], target_store_ids: [14] });
    const finishing2 = await ok(branchPath + '/finishings', {
        name: 'TUJUAN TEST',
        category_id: cat.id,
        price: 2000,
        stock: 99,
        unit_type: 'PCS',
    });
    await ok(branchPath + '/finishings/migrate', {
        source_finishing_id: f.id,
        target_finishing_id: finishing2.id,
    });
    assert.equal(
        Number(
            (await row('SELECT stock FROM finishings WHERE finishing_id=?', [finishing2.id])).stock
        ),
        99
    );
    assert(await row('SELECT finishing_id FROM finishings WHERE finishing_id=?', [f.id]));
    await ok(branchPath + '/finishings/' + f.id + '/delete', {});
    assert.equal((await request(branchPath + '/finishings/101/delete', {})).status, 400);
    await admin.query("INSERT INTO administrator_permissions VALUES(2,'save_product_variant',0)");
    assert.equal(
        (
            await request(
                branchPath + '/product-variants',
                { product_id: 210, command: 'delete', variant_id: 2100 },
                branch
            )
        ).status,
        403
    );
    assert.equal(
        (
            await request(branchPath + '/products', {
                name: 'INVALID',
                unit_type: 'PCS',
                stock: 1,
                price: '1 OR 1',
            })
        ).status,
        400
    );
    assert.equal((await request('/products?store_id=8', undefined, null)).status, 401);

    assert.equal((await ok('/products/refresh-cache', { scope: 'all' })).stores, 2);
    assert.equal((await request('/products/refresh-cache', { scope: 'all' }, branch)).status, 403);
    const empty = await ok(branchPath + '/categories', { name: 'KOSONG' });
    await ok(branchPath + '/categories/' + empty.id + '/delete', {});
    // A failed audit must roll back the product insert as well.
    await admin.query('RENAME TABLE product_creation_logs TO saved_creation_logs');
    assert.equal(
        (
            await request(branchPath + '/products', {
                name: 'AUDIT GAGAL',
                category_id: 210,
                price: 1000,
                stock: 0,
                unit_type: 'PCS',
            })
        ).status,
        400
    );
    assert.equal(
        Number((await row("SELECT COUNT(*) n FROM products WHERE name='AUDIT GAGAL'")).n),
        0
    );
    await admin.query('RENAME TABLE saved_creation_logs TO product_creation_logs');
    // Copy failures after inserting an earlier dependency roll back all destination rows.
    const good = await create('COPY ROLLBACK GOOD', 210),
        bad = await create('COPY ROLLBACK BAD', null);
    const beforeCopy = Number((await row('SELECT COUNT(*) n FROM products WHERE store_id=14')).n);
    assert.equal(
        (
            await request(branchPath + '/products/copy', {
                product_ids: [good.id, bad.id],
                target_store_ids: [14],
            })
        ).status,
        400
    );
    assert.equal(
        Number((await row('SELECT COUNT(*) n FROM products WHERE store_id=14')).n),
        beforeCopy
    );
    // Production components can be renamed/merged without changing the paid price or quantities.
    const recipe = await ok('/product-variants?store_id=8&product_id=213');
    const oldVariant = recipe.variants[0];
    const edited = await ok(branchPath + '/product-variants', {
        product_id: 213,
        variant_id: 2130,
        command: 'save',
        option_name: ['MODEL'],
        option_value: ['SATU'],
        price: '10000',
        component_name: ['METERAN SLAYER'],
        component_quantity: ['1'],
    });
    const recipe2 = await ok('/product-variants?store_id=8&product_id=213');
    const cid = recipe2.variants[0].components[0].component_id,
        rid = recipe2.variants[0].components[0].recipe_id;
    assert.equal(
        (
            await request(branchPath + '/product-variants', {
                product_id: 213,
                variant_id: 2130,
                command: 'save',
                option_name: ['MODEL'],
                option_value: ['SATU'],
                price: 10000,
                component_name: ['NAMA BATAL'],
                component_row_id: [rid],
                component_quantity: ['0'],
            })
        ).status,
        400
    );
    assert.equal(
        (await row('SELECT name FROM production_components WHERE id=?', [cid])).name,
        'METERAN SLAYER'
    );
    await admin.query(
        `INSERT INTO order_items(store_id,order_id,product_id,judul,finishing,size,quantity,unit,amount,product_variant_id,product_variant_data) VALUES(8,104,213,'SLAYER','-','-',2,5555.20,11110.40,2130,?)`,
        [
            JSON.stringify({
                components: [{ component_id: cid, name: 'METERAN SLAYER', quantity: 1 }],
                category: 'TEKSTIL',
                unit_type: 'PCS',
            }),
        ]
    );
    const vv = await ok(branchPath + '/products/migrate', {
        source_product_id: 213,
        source_variant_id: 2130,
        target_product_id: 210,
        target_variant_id: 2100,
    });
    assert.equal(vv.migrated, 1);
    const migratedVariant = await row(
        'SELECT * FROM order_items WHERE product_id=210 AND order_id=104'
    );
    assert.equal(migratedVariant.product_variant_id, 2100);
    assert.equal(Number(migratedVariant.unit), 5555.2);
    assert.equal(Number(migratedVariant.amount), 11110.4);
    assert.equal(JSON.parse(migratedVariant.product_variant_data).components[0].component_id, 1);
    // Legacy snapshots gain a master ID before their option names are changed.
    await admin.query(
        `UPDATE order_items SET product_variant_id=2130,product_id=213,product_variant_data=? WHERE order_item_id=?`,
        [
            JSON.stringify({
                components: [{ name: 'METERAN SLAYER', quantity: 1 }],
                legacy_options: { MODEL: 'SATU' },
                category: 'TEKSTIL',
                unit_type: 'PCS',
            }),
            migratedVariant.order_item_id,
        ]
    );
    const latest = await ok('/product-variants?store_id=8&product_id=213');
    await ok(branchPath + '/product-variants', {
        product_id: 213,
        command: 'configure_options',
        options_version: latest.optionsVersion,
        group_original: ['MODEL'],
        option_name: ['JENIS'],
        option_value: [''],
    });
    const linked = JSON.parse(
        (
            await row('SELECT product_variant_data FROM order_items WHERE order_item_id=?', [
                migratedVariant.order_item_id,
            ])
        ).product_variant_data
    );
    assert.equal(linked.components[0].component_id, cid);
    await ok(branchPath + '/production-components', { component_id: cid, name: 'LANYARD 2 CM' });
    assert(!(await row('SELECT * FROM production_components WHERE id=?', [cid])));
    assert.equal(
        JSON.parse(
            (
                await row('SELECT product_variant_data FROM order_items WHERE order_item_id=?', [
                    migratedVariant.order_item_id,
                ])
            ).product_variant_data
        ).components[0].component_id,
        1
    );
    // Atomic finishing migration rejects overlapping legacy stock without a snapshot.
    const sourceFinishing = await ok(branchPath + '/finishings', {
        name: 'ASAL STOCK',
        category_id: cat.id,
        price: 100,
        stock: 7,
        unit_type: 'PCS',
    });
    await admin.query('UPDATE order_items SET finishing=? WHERE order_item_id=?', [
        sourceFinishing.id + ',' + finishing2.id,
        migratedVariant.order_item_id,
    ]);
    assert.equal(
        (
            await request(branchPath + '/finishings/migrate', {
                source_finishing_id: sourceFinishing.id,
                target_finishing_id: finishing2.id,
            })
        ).status,
        400
    );
    assert.equal(
        (
            await row('SELECT finishing FROM order_items WHERE order_item_id=?', [
                migratedVariant.order_item_id,
            ])
        ).finishing,
        sourceFinishing.id + ',' + finishing2.id
    );
    const pricing = {
        rules: [],
        measure: 'pcs',
        factor: 1,
        normal: 5555.2,
        base: 10000,
        stock: {
            products: { 213: 1 },
            finishings: { [sourceFinishing.id]: 1, [finishing2.id]: 2 },
        },
        variant: 2130,
    };
    await admin.query('UPDATE order_items SET tier_price_data=? WHERE order_item_id=?', [
        JSON.stringify(pricing),
        migratedVariant.order_item_id,
    ]);
    await ok(branchPath + '/finishings/migrate', {
        source_finishing_id: sourceFinishing.id,
        target_finishing_id: finishing2.id,
    });
    const remapped = await row(
        'SELECT finishing,tier_price_data FROM order_items WHERE order_item_id=?',
        [migratedVariant.order_item_id]
    );
    assert.equal(remapped.finishing, String(finishing2.id));
    assert.equal(JSON.parse(remapped.tier_price_data).stock.finishings[finishing2.id], 3);
    assert.equal(
        Number(
            (await row('SELECT stock FROM finishings WHERE finishing_id=?', [finishing2.id])).stock
        ),
        99
    );
    console.log(
        'PASS: ' +
            checks +
            ' Center catalog checks; scope, CRUD, variants/components, migration, packages, laser, bundles, selected copying and stock preservation. Artifacts: ' +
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
