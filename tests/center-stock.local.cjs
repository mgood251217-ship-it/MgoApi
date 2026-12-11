// Test lokal singkat; semua mutasi dibatalkan dan cache/realtime tidak dikirim.
const assert = require('node:assert/strict');
const env = require('../src/config/env');
assert(
    env.db.name === 'db_lokal' && ['localhost', '127.0.0.1', '::1'].includes(env.db.host),
    'Hanya db_lokal lokal.'
);
const pool = require('../src/config/db');
let connection,
    checks = 0;
(async () => {
    connection = await pool.getConnection();
    const [[administrator]] = await connection.query(
        "SELECT administrator_id,access FROM administrator WHERE access='ALL' LIMIT 1"
    );
    const [[store]] = await connection.query(
        'SELECT store_id FROM stores ORDER BY store_id LIMIT 1'
    );
    assert(administrator && store);
    const txPath = require.resolve('../src/utils/centerTransaction'),
        cachePath = require.resolve('../src/utils/centerCache');
    require(txPath);
    require(cachePath);
    const originalTx = require.cache[txPath].exports,
        originalCache = require.cache[cachePath].exports,
        db = { query: (sql, values) => connection.query({ sql, dateStrings: true }, values) };
    require.cache[txPath].exports = (work) => work(db);
    require.cache[cachePath].exports = () => true;
    await connection.beginTransaction();
    const sid = Number(store.store_id);
    function call(file, method, body = {}, query = {}, params = {}, fileUpload = null, all = true) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => reject(Error('Batas 5 detik: ' + file + '.' + method)),
                5000
            );
            require('../src/controllers/center/' + file)[method](
                {
                    administrator: { ...administrator, access: all ? 'ALL' : 'BRANCH' },
                    centerStore: sid,
                    body,
                    query,
                    params,
                    file: fileUpload,
                },
                {
                    status() {
                        return this;
                    },
                    set() {
                        return this;
                    },
                    json(value) {
                        clearTimeout(timer);
                        checks++;
                        resolve(value.data);
                    },
                    send(value) {
                        clearTimeout(timer);
                        checks++;
                        resolve(value);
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
            'GlobalStockController',
            'GlobalStockMasterController',
            'ActivityController',
            'MaklunController',
        ])
            await call(file, 'index', {}, { store_id: String(sid) });
        await call('MaklunController', 'index', {}, { store_id: String(sid), tab: 'keluar' });
        const [[activity]] = await db.query(
            'SELECT a.store_id,DATE(a.date) AS day FROM activity a JOIN stores s ON s.store_id=a.store_id ORDER BY a.activity_id DESC LIMIT 1'
        );
        if (activity)
            await call(
                'ActivityController',
                'index',
                {},
                {
                    store_id: String(activity.store_id),
                    start_date: activity.day,
                    end_date: activity.day,
                }
            );
        const [[archive]] = await connection.query(
            'SELECT d.store_id,d.order_id FROM deleted_orders d JOIN stores s ON s.store_id=d.store_id ORDER BY d.deleted_at DESC LIMIT 1'
        );
        if (archive) {
            const detail = await call(
                'ActivityController',
                'index',
                {},
                { store_id: String(archive.store_id), archive_order_id: String(archive.order_id) }
            );
            assert.equal(Number(detail.selectedArchive.order_id), Number(archive.order_id));
        }
        const [[maklun]] = await db.query(
            'SELECT oi.store_id,DATE(o.date) AS day FROM order_items oi JOIN orders o ON o.order_id=oi.order_id AND o.store_id=oi.store_id JOIN stores s ON s.store_id=oi.store_id WHERE oi.maklun>0 ORDER BY oi.order_item_id DESC LIMIT 1'
        );
        if (maklun)
            await call(
                'MaklunController',
                'index',
                {},
                {
                    store_id: String(maklun.store_id),
                    start_date: maklun.day,
                    end_date: maklun.day,
                    tab: 'keluar',
                }
            );
        const stocks = 'GlobalStockController',
            masters = 'GlobalStockMasterController',
            name = 'MGO STOCK ROLLBACK ' + Date.now();
        const category = await call(stocks, 'createCategory', { name });
        const create = (label) =>
            call(stocks, 'create', {
                name: label,
                variant: '',
                unit_type: 'PCS',
                price: '1000.20',
                category_id: category.id,
            });
        const a = await create(name + ' A'),
            b = await create(name + ' B');
        await call(
            stocks,
            'update',
            {
                name: name + ' B',
                variant: 'B',
                unit_type: 'PCS',
                price: '1200.20',
                category_id: category.id,
            },
            {},
            { id: b.id }
        );
        const source = await connection.query('SELECT price FROM global_stocks WHERE id=?', [b.id]);
        assert.equal(Number(source[0][0].price), 1200.2);
        const csv = await call(stocks, 'exportCsv');
        assert(csv.includes('Nama Kategori,Nama Barang,Varian,Satuan,Harga Dasar'));
        const data =
            'Nama Kategori;Nama Barang;Varian;Satuan;Harga Dasar\r\n"' +
            name +
            '";"' +
            name +
            ' CSV";"VAR;SATU";ROLL;"1234,20"\r\n';
        const imported = await call(
            stocks,
            'importCsv',
            {},
            {},
            {},
            { originalname: 'test.csv', buffer: Buffer.from(data) }
        );
        assert.equal(imported.imported, 1);
        const repeated = await call(
            stocks,
            'importCsv',
            {},
            {},
            {},
            { originalname: 'test.csv', buffer: Buffer.from(data) }
        );
        assert.equal(repeated.unchanged, 1);
        const csvReader = require('../src/requests/center/StockCsvRequest');
        assert.throws(
            () =>
                csvReader.read({ originalname: 'bad.csv', buffer: Buffer.from('salah,header\n') }),
            /header/
        );
        assert.equal(
            csvReader.read({
                originalname: 'quoted.csv',
                buffer: Buffer.from(
                    '"Nama Kategori";"Nama Barang";"Varian";"Satuan";"Harga Dasar"\nCAT;ITEM;;PCS;1000\n'
                ),
            })[0].price,
            '1000'
        );
        const legacy = require('../src/requests/center/StockRequest').metadata({ size: 'M' });
        assert.equal(legacy.variant, 'M');
        assert.equal(legacy.unit_type, 'PCS');
        assert.equal(legacy.explicit_unit, false);
        const mc = await call(masters, 'save', { command: 'category', name });
        const editedCategory = await call(masters, 'save', {
            command: 'category',
            id: mc.id,
            name: name + ' EDIT',
        });
        assert.equal(editedCategory.id, mc.id);
        const [[categoryName]] = await connection.query(
            'SELECT name FROM global_stock_master_categories WHERE id=?',
            [mc.id]
        );
        assert.equal(categoryName.name, name + ' EDIT');
        const master = await call(masters, 'save', {
            command: 'item',
            category_id: mc.id,
            name: name + ' A',
            variant: '',
            unit_type: 'PCS',
            price: 2000,
        });
        const connected = await call(masters, 'save', { command: 'auto_link' });
        assert(connected.linked >= 1);
        const masterIndex = await call(
            masters,
            'index',
            {},
            { store_id: String(sid), tab: 'master' }
        );
        const linkedMaster = masterIndex.items.find((item) => Number(item.id) === master.id);
        assert(linkedMaster);
        assert(linkedMaster.linked_stores.some((store) => Number(store.store_id) === sid));
        assert.equal(linkedMaster.linked_count, linkedMaster.linked_stores.length);
        assert.equal(
            Number(
                (
                    await connection.query(
                        'SELECT global_stock_master_id FROM global_stocks WHERE id=?',
                        [a.id]
                    )
                )[0][0].global_stock_master_id
            ),
            master.id
        );
        await connection.query('UPDATE global_stocks SET unit_type=? WHERE id=?', [' pcs ', a.id]);
        await connection.query('UPDATE global_stock_masters SET unit_type=? WHERE id=?', [
            'pcs',
            master.id,
        ]);
        await call(masters, 'save', {
            command: 'link',
            store_id: sid,
            local_id: a.id,
            master_id: 0,
            expected_master_id: master.id,
        });
        await call(masters, 'save', {
            command: 'link',
            store_id: sid,
            local_id: a.id,
            master_id: master.id,
            expected_master_id: 0,
        });
        assert.equal(
            Number(
                (
                    await connection.query(
                        'SELECT global_stock_master_id FROM global_stocks WHERE id=?',
                        [a.id]
                    )
                )[0][0].global_stock_master_id
            ),
            master.id
        );
        await connection.query('UPDATE global_stocks SET unit_type=? WHERE id=?', ['ROLL', b.id]);
        await assert.rejects(
            call(masters, 'save', {
                command: 'link',
                store_id: sid,
                local_id: b.id,
                master_id: master.id,
                expected_master_id: 0,
            }),
            /Satuan barang cabang dan global harus sama/
        );
        await connection.query('UPDATE global_stocks SET unit_type=? WHERE id IN (?)', [
            'PCS',
            [a.id, b.id],
        ]);
        await connection.query('UPDATE global_stock_masters SET unit_type=? WHERE id=?', [
            'PCS',
            master.id,
        ]);
        await assert.rejects(
            call(masters, 'save', {
                command: 'link',
                store_id: sid,
                local_id: b.id,
                master_id: master.id,
            }),
            /lain sudah terhubung/
        );
        await call(masters, 'save', {
            command: 'item',
            id: master.id,
            category_id: mc.id,
            name: name + ' EDIT',
            variant: '',
            unit_type: 'PCS',
            price: 9999,
            save_scope: 'linked',
            linked_fields: ['name'],
        });
        const [[preserved]] = await connection.query(
            'SELECT name,price FROM global_stocks WHERE id=?',
            [a.id]
        );
        assert.equal(preserved.name, name + ' EDIT');
        assert.equal(Number(preserved.price), 1000.2);
        const provided = await call(masters, 'save', {
            command: 'provide_all',
            master_id: master.id,
            provide_scope: 'variant',
        });
        assert(provided.counts.created >= 0);
        const again = await call(masters, 'save', {
            command: 'provide_all',
            master_id: master.id,
            provide_scope: 'variant',
        });
        assert.equal(again.counts.created, 0);
        assert.equal(again.counts.connected, 0);
        const selected = await call(masters, 'save', {
            command: 'provide_all',
            master_id: master.id,
            provide_scope: 'variant',
            target_store_ids: [sid],
        });
        assert.equal(selected.counts.existing, 1);
        assert.equal(selected.counts.created, 0);
        assert.equal(selected.counts.connected, 0);
        const categoryResult = await call(masters, 'save', {
            command: 'provide_all',
            master_id: master.id,
            provide_scope: 'category',
            target_store_ids: [sid],
        });
        assert(categoryResult.counts.existing >= 1);
        assert.equal(categoryResult.counts.created, 0);
        assert.equal(categoryResult.counts.connected, 0);
        await assert.rejects(
            call(masters, 'save', { command: 'delete', id: master.id }),
            /masih terhubung/
        );
        await assert.rejects(
            call(masters, 'save', {
                command: 'link',
                store_id: sid,
                local_id: a.id,
                master_id: master.id,
                expected_master_id: 0,
            }),
            /sudah berubah/
        );
        await connection.query('UPDATE global_stocks SET current_stock=10 WHERE id=?', [a.id]);
        await connection.query('UPDATE global_stocks SET current_stock=3.1250 WHERE id=?', [b.id]);
        await connection.query(
            "INSERT INTO global_stock_daily_values(global_stock_id,store_id,stock_in,stock_out,date) VALUES(?,?,2,0,'2025-01-02'),(?,?,0,0.8750,'2025-02-03')",
            [a.id, sid, b.id, sid]
        );
        await connection.query(
            "INSERT INTO global_stock_monthly_values(global_stock_id,store_id,month_year,initial_stock,final_stock,opening_adjustment) VALUES(?,?,'2025-01',8,10,0),(?,?,'2025-02',4,3.1250,0)",
            [a.id, sid, b.id, sid]
        );
        await assert.rejects(call(stocks, 'delete', {}, {}, { id: b.id }), /memiliki riwayat/);
        const migrated = await call('GlobalStockMigrationController', 'migrate', {
            source_ids: [b.id],
            source_count: 1,
            target_id: a.id,
        });
        assert.equal(migrated.current_stock, 13.125);
        assert.equal(
            (await connection.query('SELECT id FROM global_stocks WHERE id=?', [b.id]))[0].length,
            0
        );
        const [[feb]] = await connection.query(
            "SELECT initial_stock,final_stock,opening_adjustment FROM global_stock_monthly_values WHERE store_id=? AND global_stock_id=? AND month_year='2025-02'",
            [sid, a.id]
        );
        assert.equal(Number(feb.initial_stock), 14);
        assert.equal(Number(feb.final_stock), 13.125);
        assert.equal(Number(feb.opening_adjustment), 4);
        assert.equal(
            Number(
                (
                    await connection.query(
                        'SELECT global_stock_master_id FROM global_stocks WHERE id=?',
                        [a.id]
                    )
                )[0][0].global_stock_master_id
            ),
            master.id
        );
        await assert.rejects(
            call('GlobalStockMigrationController', 'migrate', {
                source_ids: [a.id, a.id],
                target_id: 99999999,
            }),
            /berulang/
        );
        await assert.rejects(
            call(masters, 'save', { command: 'auto_link' }, {}, {}, null, false),
            /ALL/
        );
        await assert.rejects(
            call(
                'ActivityController',
                'index',
                {},
                { start_date: '2025-02-02', end_date: '2025-01-01' }
            ),
            /Tanggal awal/
        );
        await call(masters, 'save', { command: 'category', id: mc.id, delete: '1' });
        for (const [table, column, value] of [
            ['global_stock_master_categories', 'id', mc.id],
            ['global_stock_masters', 'category_id', mc.id],
            ['global_stocks', 'global_stock_master_id', master.id],
        ]) {
            const [rows] = await connection.query(`SELECT 1 FROM ${table} WHERE ${column}=?`, [
                value,
            ]);
            assert.equal(rows.length, 0, table);
        }
        await connection.query(
            'INSERT INTO global_stock_deliveries(store_id,to_store_id,global_stock_id,to_global_stock_id,qty,date) VALUES(?,?,?,?,?,?)',
            [sid, sid, a.id, a.id, '1.0000', '2025-03-01']
        );
        await call(stocks, 'deleteCategory', {}, {}, { id: category.id });
        for (const [table, column] of [
            ['global_stock_categories', 'id'],
            ['global_stocks', 'global_stock_category_id'],
            ['global_stock_daily_values', 'global_stock_id'],
            ['global_stock_monthly_values', 'global_stock_id'],
            ['global_stock_deliveries', 'global_stock_id'],
        ]) {
            const [rows] = await connection.query(`SELECT 1 FROM ${table} WHERE ${column}=?`, [
                table === 'global_stock_categories'
                    ? category.id
                    : table === 'global_stocks'
                      ? category.id
                      : a.id,
            ]);
            assert.equal(rows.length, 0, table);
        }
        console.log(
            'PASS: ' +
                checks +
                ' pemeriksaan tahap 5 lokal; laporan, katalog/CSV, master/hubungan, provision berulang dan migrasi saldo/riwayat 4 desimal.'
        );
    } finally {
        await connection.rollback();
        require.cache[txPath].exports = originalTx;
        require.cache[cachePath].exports = originalCache;
        console.log('ROLLBACK: data uji dibatalkan; cache/realtime tidak dikirim.');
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
