// Pemeriksaan singkat pada XAMPP lokal. Mutasi memakai satu transaksi lalu ROLLBACK.
const assert = require('node:assert/strict');
const env = require('../src/config/env');
assert(
    ['localhost', '127.0.0.1', '::1'].includes(env.db.host) && env.db.name === 'db_lokal',
    'Hanya boleh memakai db_lokal lokal.'
);
const pool = require('../src/config/db');
let connection,
    checks = 0;
(async () => {
    connection = await pool.getConnection();
    const [[administrator]] = await connection.query(
        "SELECT administrator_id,access FROM administrator WHERE access='ALL' LIMIT 1"
    );
    assert(administrator, 'Administrator ALL lokal diperlukan.');
    const txPath = require.resolve('../src/utils/centerTransaction'),
        cachePath = require.resolve('../src/utils/centerCache');
    require(txPath);
    require(cachePath);
    const originalTx = require.cache[txPath].exports,
        originalCache = require.cache[cachePath].exports;
    // Tidak meng-commit perubahan dan tidak mengirim cache/realtime dari pengujian.
    const db = { query: (sql, values) => connection.query({ sql, dateStrings: true }, values) };
    require.cache[txPath].exports = (work) => work(db);
    require.cache[cachePath].exports = () => true;
    await connection.beginTransaction();
    async function call(file, method, body = {}, query = {}, all = true) {
        const req = {
            administrator: { ...administrator, access: all ? 'ALL' : 'BRANCH' },
            body,
            query,
            params: {},
            centerStore: Number(body.store_id || 0),
        };
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('Pemeriksaan melebihi 5 detik.')), 5000);
            require('../src/controllers/center/' + file)[method](
                req,
                {
                    status() {
                        return this;
                    },
                    json(value) {
                        clearTimeout(timer);
                        checks++;
                        resolve(value.data);
                    },
                },
                (e) => {
                    clearTimeout(timer);
                    reject(e);
                }
            );
        });
    }
    try {
        for (const file of [
            'GlobalProductController',
            'GlobalFinishingController',
            'PriceTierController',
            'PromotionController',
            'ProductHistoryController',
        ])
            await call(file, 'index');
        const [[local]] = await connection.query(
            "SELECT p.product_id,p.store_id,p.price FROM products p JOIN stores s ON s.store_id=p.store_id JOIN categories c ON c.category_id=p.category_id AND c.store_id=p.store_id WHERE p.unit_type='PCS' AND c.name<>'JASA' ORDER BY p.product_id DESC LIMIT 1"
        );
        assert(local);
        const product = 'GlobalProductController',
            finishing = 'GlobalFinishingController';
        await call('PriceTierController', 'save', {
            store_id: local.store_id,
            product_id: local.product_id,
            command: 'save',
            quantity_above: ['10', '25'],
            price: ['1234.20', '999'],
        });
        assert.equal(
            (
                await connection.query(
                    'SELECT COUNT(*) n FROM product_price_tiers WHERE store_id=? AND product_id=?',
                    [local.store_id, local.product_id]
                )
            )[0][0].n,
            2
        );
        await assert.rejects(
            call('PriceTierController', 'save', {
                store_id: local.store_id,
                product_id: local.product_id,
                command: 'save',
                quantity_above: ['10', '10'],
                price: [1000, 900],
            }),
            /sama/
        );
        await call('PromotionController', 'save', {
            store_id: local.store_id,
            product_id: local.product_id,
            command: 'save',
            buy_quantity: 10,
            free_quantity: 1,
        });
        assert.equal(
            (
                await connection.query(
                    'SELECT buy_quantity FROM product_promotions WHERE store_id=? AND product_id=?',
                    [local.store_id, local.product_id]
                )
            )[0][0].buy_quantity,
            10
        );
        const name = 'MGO ROLLBACK ' + Date.now();
        const created = await call(product, 'save', {
                command: 'save',
                name,
                category: 'TEKSTIL',
                unit_type: 'PCS',
                track_stock: '0',
            }),
            id = created.global_id;
        const added = await call(product, 'save', {
                command: 'add_variant',
                global_id: id,
                variant_option_names: ['MODEL'],
                variant_option_values: ['SATU'],
            }),
            variant = added.variant_id;
        await call(product, 'save', {
            command: 'prices',
            global_id: id,
            maklun_price: '111.20',
            failed_price: '22.20',
            variant_prices: { [variant]: '' },
            variant_failure_prices: { [variant]: '5.20' },
        });
        const [[globalPrice]] = await connection.query(
            'SELECT maklun_price,failed_price FROM global_products WHERE id=?',
            [id]
        );
        assert.equal(Number(globalPrice.maklun_price), 111.2);
        assert.equal(Number(globalPrice.failed_price), 22.2);
        await call(product, 'save', {
            command: 'link',
            global_id: id,
            store_id: local.store_id,
            product_id: local.product_id,
        });
        await call(product, 'save', {
            command: 'save',
            global_id: id,
            name: name + ' EDIT',
            category: 'TEKSTIL',
            unit_type: 'PCS',
            track_stock: '0',
            save_scope: 'linked',
            linked_fields: ['name'],
        });
        const [[renamed]] = await connection.query(
            'SELECT name,price FROM products WHERE product_id=?',
            [local.product_id]
        );
        assert.equal(renamed.name, name + ' EDIT');
        assert.equal(renamed.price, local.price);
        await call(product, 'save', {
            command: 'edit_variant',
            global_id: id,
            edit_variant_id: variant,
            variant_save_scope: 'global',
            variant_option_names: ['MODEL'],
            variant_option_values: ['DUA'],
        });
        assert.equal(
            JSON.parse(
                (
                    await connection.query(
                        'SELECT options_json FROM global_product_variants WHERE id=?',
                        [variant]
                    )
                )[0][0].options_json
            ).MODEL,
            'DUA'
        );
        const provisionInput = {
            command: 'provide_all',
            global_id: id,
            provide_price: '777',
            provide_variant_ids: [variant],
            provide_variant_prices: { [variant]: '888' },
            provide_recipes: { [variant]: [{ name: 'METERAN UJI', quantity: '1' }] },
        };
        const provided = await call(product, 'save', provisionInput);
        assert(
            provided.counts.created > 0 && provided.counts.added > 0,
            'Produk/varian ditambahkan ke cabang yang belum punya.'
        );
        const [[localVariant]] = await connection.query(
            'SELECT v.id,v.price,p.stock FROM product_variants v JOIN products p ON p.product_id=v.product_id AND p.store_id=v.store_id WHERE p.global_product_id=? AND v.global_variant_id=? LIMIT 1',
            [id, variant]
        );
        assert.equal(Number(localVariant.stock), 0);
        assert.equal(Number(localVariant.price), 888);
        const again = await call(product, 'save', {
            ...provisionInput,
            provide_variant_prices: { [variant]: '999' },
        });
        assert.equal(again.counts.created, 0);
        assert.equal(again.counts.added, 0);
        assert.equal(
            Number(
                (
                    await connection.query('SELECT price FROM product_variants WHERE id=?', [
                        localVariant.id,
                    ])
                )[0][0].price
            ),
            888
        );
        await call(product, 'save', {
            command: 'edit_variant',
            global_id: id,
            edit_variant_id: variant,
            variant_save_scope: 'linked',
            variant_option_names: ['MODEL'],
            variant_option_values: ['TIGA'],
        });
        assert.equal(
            JSON.parse(
                (
                    await connection.query('SELECT options_json FROM product_variants WHERE id=?', [
                        localVariant.id,
                    ])
                )[0][0].options_json
            ).MODEL,
            'TIGA'
        );
        await call(product, 'save', {
            command: 'variant_sale_prices',
            global_id: id,
            sale_variant_ids: [variant],
            variant_sale_prices: { [variant]: '999.20' },
        });
        assert.equal(
            Number(
                (
                    await connection.query('SELECT price FROM product_variants WHERE id=?', [
                        localVariant.id,
                    ])
                )[0][0].price
            ),
            999.2
        );
        const [sourceProduct] = await connection.query(
            'INSERT INTO products(store_id,category_id,name,unit_type,price,stock,track_stock) SELECT store_id,category_id,?,unit_type,1000,0,0 FROM products WHERE product_id=?',
            [name + ' IMPORT', local.product_id]
        );
        const model = new (require('../src/models/center/GlobalCatalog'))(db);
        const sourceVariant = await model.saveOptions(
            local.store_id,
            sourceProduct.insertId,
            0,
            { MODEL: 'REGULER' },
            1200
        );
        const imported = await call(product, 'save', {
            command: 'import_product',
            store_id: local.store_id,
            product_id: sourceProduct.insertId,
        });
        assert.equal(imported.variants, 1);
        assert.equal(
            Number(
                (
                    await connection.query('SELECT maklun_price FROM global_products WHERE id=?', [
                        imported.global_id,
                    ])
                )[0][0].maklun_price
            ),
            0
        );
        assert(
            (
                await connection.query(
                    'SELECT global_variant_id FROM product_variants WHERE id=?',
                    [sourceVariant]
                )
            )[0][0].global_variant_id > 0
        );
        const [[f]] = await connection.query(
            "SELECT f.finishing_id,f.store_id,f.price FROM finishings f JOIN stores s ON s.store_id=f.store_id WHERE f.unit_type='PCS' LIMIT 1"
        );
        assert(f);
        const globalF = await call(finishing, 'save', {
            command: 'save',
            name: name + ' FINISHING',
            category: 'INDOOR',
            unit_type: 'PCS',
            track_stock: '1',
        });
        await call(finishing, 'save', {
            command: 'link',
            global_id: globalF.global_id,
            store_id: f.store_id,
            finishing_id: f.finishing_id,
        });
        await call(finishing, 'save', {
            command: 'prices',
            global_id: globalF.global_id,
            maklun_price: '123.20',
            failed_price: '12.20',
        });
        await assert.rejects(call(product, 'index', {}, {}, false), /ALL/);
        await assert.rejects(call(finishing, 'save', { command: 'save' }, {}, false), /ALL/);
        await assert.rejects(
            call(product, 'save', {
                command: 'link',
                global_id: id,
                store_id: local.store_id,
                product_id: 999999999,
            }),
            /tidak ditemukan/
        );
        console.log(
            'PASS: ' +
                checks +
                ' pemeriksaan tahap 4 pada db_lokal; read, harga bertingkat/promo, global/varian, penerapan kolom pilihan, finishing, dan akses ALL.'
        );
    } finally {
        await connection.rollback();
        require.cache[txPath].exports = originalTx;
        require.cache[cachePath].exports = originalCache;
        console.log('ROLLBACK: seluruh data uji dibatalkan; cache/realtime tidak dikirim.');
    }
})()
    .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (connection) connection.release();
        await pool.end();
    });
