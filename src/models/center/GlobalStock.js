const db = require('../../config/db');
const Schema = require('../Schema');
const Core = require('../GlobalStock');
const BusinessError = require('../../utils/BusinessError');
const tables = new Set([
    'global_stocks',
    'global_stock_categories',
    'global_stock_masters',
    'global_stock_master_categories',
]);
const schemas = new WeakMap();

const GlobalStock = {
    core: Core,

    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    normalize(rows) {
        return rows.map((row) => ({
            ...row,
            variant:
                String(row.variant ?? '').trim() === '-' ? '' : String(row.variant ?? '').trim(),
            unit_type:
                String(row.unit_type ?? 'PCS')
                    .trim()
                    .toUpperCase() || 'PCS',
        }));
    },

    async ready(schema = null, connection = db) {
        schema ??= GlobalStock.schemaFor(connection);
        return (
            (await schema.has('global_stock_masters')) &&
            (await schema.has('global_stock_master_categories')) &&
            (await schema.has('global_stocks', 'variant', 'unit_type', 'global_stock_master_id'))
        );
    },

    async requireCatalog(schema = null, connection = db) {
        schema ??= GlobalStock.schemaFor(connection);
        if (!(await schema.has('global_stocks', 'variant', 'unit_type')))
            throw new BusinessError('Skema varian dan satuan stok belum tersedia.');
    },

    async find(table, id, store = null, required = true, connection = db) {
        if (!tables.has(table)) throw Error('Invalid stock table');
        const [[row]] = await connection.query(
            `SELECT * FROM ${table} WHERE id=?${store !== null ? ' AND store_id=?' : ''} FOR UPDATE`,
            store !== null ? [id, store] : [id]
        );
        if (!row && required) throw new BusinessError('Barang atau kategori tidak ditemukan.');
        return row;
    },

    async save(table, id, data, store = null, schema = null, connection = db) {
        schema ??= GlobalStock.schemaFor(connection);
        if (!tables.has(table)) throw Error('Invalid stock table');
        const columns = await schema.columns(table),
            fields = Object.keys(data);
        if (fields.some((f) => !/^\w+$/.test(f) || f === 'id' || !columns.has(f)))
            throw Error('Invalid stock column');
        if (id) {
            await connection.query(
                `UPDATE ${table} SET ${fields.map((f) => '`' + f + '`=?').join(',')} WHERE id=?${store !== null ? ' AND store_id=?' : ''}`,
                [...Object.values(data), id, ...(store !== null ? [store] : [])]
            );
            return id;
        }
        const [result] = await connection.query(
            `INSERT INTO ${table}(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`,
            Object.values(data)
        );
        return result.insertId;
    },

    async delete(table, id, store = null, connection = db) {
        if (!tables.has(table)) throw Error('Invalid stock table');
        await connection.query(
            `DELETE FROM ${table} WHERE id=?${store !== null ? ' AND store_id=?' : ''}`,
            store !== null ? [id, store] : [id]
        );
    },

    async stocks(store, ids = null, connection = db) {
        return GlobalStock.normalize(
            (
                await connection.query(
                    `SELECT s.*,c.name AS category_name FROM global_stocks s JOIN global_stock_categories c ON c.id=s.global_stock_category_id AND c.store_id=? WHERE s.store_id=?${ids ? ' AND s.id IN (?)' : ''} ORDER BY s.id FOR UPDATE`,
                    ids ? [store, store, ids] : [store, store]
                )
            )[0]
        );
    },

    async ensureDeletable(store, ids, connection = db) {
        if (!ids.length) return;
        for (const table of ['global_stock_daily_values', 'global_stock_monthly_values'])
            if (
                (
                    await connection.query(
                        `SELECT 1 FROM ${table} WHERE store_id=? AND global_stock_id IN (?) LIMIT 1`,
                        [store, ids]
                    )
                )[0].length
            )
                throw new BusinessError(
                    'Barang atau kategori memiliki riwayat stok sehingga tidak dapat dihapus.'
                );
        if (
            (
                await connection.query(
                    'SELECT 1 FROM global_stock_deliveries WHERE (store_id=? AND global_stock_id IN (?)) OR (to_store_id=? AND to_global_stock_id IN (?)) LIMIT 1',
                    [store, ids, store, ids]
                )
            )[0].length
        )
            throw new BusinessError(
                'Barang atau kategori memiliki riwayat pengiriman sehingga tidak dapat dihapus.'
            );
    },

    async deleteCategoryHistory(store, ids, connection = db) {
        if (!ids.length) return;
        for (const table of ['global_stock_daily_values', 'global_stock_monthly_values'])
            await connection.query(
                `DELETE FROM ${table} WHERE store_id=? AND global_stock_id IN (?)`,
                [store, ids]
            );
        await connection.query(
            'DELETE FROM global_stock_deliveries WHERE (store_id=? AND global_stock_id IN (?)) OR (to_store_id=? AND to_global_stock_id IN (?))',
            [store, ids, store, ids]
        );
    },

    async masterCategories(connection = db) {
        return (
            await connection.query('SELECT * FROM global_stock_master_categories ORDER BY name,id')
        )[0];
    },

    async masters(connection = db) {
        return (
            await connection.query(
                'SELECT m.*,c.name AS category_name,(SELECT COUNT(*) FROM global_stocks s WHERE s.global_stock_master_id=m.id) AS linked_count FROM global_stock_masters m JOIN global_stock_master_categories c ON c.id=m.category_id ORDER BY c.name,m.name,m.variant,m.id'
            )
        )[0];
    },

    async linkedStores(connection = db) {
        return (
            await connection.query(
                'SELECT s.global_stock_master_id AS master_id,s.store_id,t.name AS store_name FROM global_stocks s JOIN stores t ON t.store_id=s.store_id WHERE s.global_stock_master_id IS NOT NULL GROUP BY s.global_stock_master_id,s.store_id,t.name ORDER BY t.name,s.store_id'
            )
        )[0];
    },

    async deleteMasterCategory(id, connection = db) {
        const [stores] = await connection.query(
            'SELECT DISTINCT s.store_id FROM global_stocks s JOIN global_stock_masters m ON m.id=s.global_stock_master_id WHERE m.category_id=?',
            [id]
        );
        await connection.query(
            'UPDATE global_stocks SET global_stock_master_id=NULL WHERE global_stock_master_id IN (SELECT id FROM global_stock_masters WHERE category_id=?)',
            [id]
        );
        await connection.query('DELETE FROM global_stock_masters WHERE category_id=?', [id]);
        await connection.query('DELETE FROM global_stock_master_categories WHERE id=?', [id]);
        return stores.map((row) => Number(row.store_id));
    },

    async locals(store = 0, connection = db) {
        return GlobalStock.normalize(
            (
                await connection.query(
                    `SELECT s.*,c.name AS category_name FROM global_stocks s JOIN global_stock_categories c ON c.id=s.global_stock_category_id AND c.store_id=s.store_id ${store ? 'WHERE s.store_id=?' : ''} ORDER BY s.store_id,s.id`,
                    store ? [store] : []
                )
            )[0]
        );
    },

    async links(store, connection = db) {
        return (
            await connection.query(
                'SELECT s.id AS stock_id,s.global_stock_master_id AS reference_id,m.id AS master_id,m.name,m.variant,m.unit_type,m.category_id,c.name AS category_name FROM global_stocks s LEFT JOIN global_stock_masters m ON m.id=s.global_stock_master_id LEFT JOIN global_stock_master_categories c ON c.id=m.category_id WHERE s.store_id=? AND s.global_stock_master_id IS NOT NULL',
                [store]
            )
        )[0];
    },

    async linked(master, connection = db) {
        return (
            await connection.query(
                'SELECT * FROM global_stocks WHERE global_stock_master_id=? ORDER BY store_id,id FOR UPDATE',
                [master]
            )
        )[0];
    },

    async link(store, id, master, connection = db) {
        await connection.query(
            'UPDATE global_stocks SET global_stock_master_id=? WHERE id=? AND store_id=?',
            [master || null, id, store]
        );
    },

    async lockStores(connection = db) {
        return (
            await connection.query('SELECT store_id,name FROM stores ORDER BY store_id FOR UPDATE')
        )[0];
    },

    async daily(store, ids, connection = db) {
        return (
            await connection.query(
                'SELECT global_stock_id,date,SUM(stock_in) AS stock_in,SUM(stock_out) AS stock_out FROM global_stock_daily_values WHERE store_id=? AND global_stock_id IN (?) GROUP BY global_stock_id,date ORDER BY date',
                [store, ids]
            )
        )[0];
    },

    async monthly(store, ids, connection = db) {
        return (
            await connection.query(
                'SELECT * FROM global_stock_monthly_values WHERE store_id=? AND global_stock_id IN (?) ORDER BY month_year,id',
                [store, ids]
            )
        )[0];
    },

    async migrationDeliveries(store, ids, connection = db) {
        return (
            await connection.query(
                'SELECT id,store_id,to_store_id FROM global_stock_deliveries WHERE (store_id=? AND global_stock_id IN (?)) OR (to_store_id=? AND to_global_stock_id IN (?)) ORDER BY id FOR UPDATE',
                [store, ids, store, ids]
            )
        )[0];
    },

    async foreignHistory(store, ids, connection = db) {
        return (
            (
                await connection.query(
                    'SELECT 1 FROM global_stock_daily_values WHERE store_id<>? AND global_stock_id IN (?) UNION ALL SELECT 1 FROM global_stock_monthly_values WHERE store_id<>? AND global_stock_id IN (?) UNION ALL SELECT 1 FROM global_stock_deliveries WHERE (store_id<>? AND global_stock_id IN (?)) OR (to_store_id<>? AND to_global_stock_id IN (?)) LIMIT 1',
                    [store, ids, store, ids, store, ids, store, ids]
                )
            )[0].length > 0
        );
    },

    async replaceHistory(store, ids, target, daily, monthly, connection = db) {
        for (const table of ['global_stock_daily_values', 'global_stock_monthly_values'])
            await connection.query(
                `DELETE FROM ${table} WHERE store_id=? AND global_stock_id IN (?)`,
                [store, ids]
            );
        for (const [date, row] of daily)
            await GlobalStock.core.createDailyStock(
                target,
                store,
                row.in,
                row.out,
                date,
                connection
            );
        for (const [month, row] of monthly)
            await connection.query(
                'INSERT INTO global_stock_monthly_values(global_stock_id,store_id,month_year,initial_stock,final_stock,opening_adjustment) VALUES(?,?,?,?,?,?)',
                [target, store, month, row.initial, row.final, row.adjustment]
            );
    },

    async moveDeliveries(store, sources, target, connection = db) {
        await connection.query(
            'UPDATE global_stock_deliveries SET global_stock_id=CASE WHEN store_id=? AND global_stock_id IN (?) THEN ? ELSE global_stock_id END,to_global_stock_id=CASE WHEN to_store_id=? AND to_global_stock_id IN (?) THEN ? ELSE to_global_stock_id END WHERE (store_id=? AND global_stock_id IN (?)) OR (to_store_id=? AND to_global_stock_id IN (?))',
            [store, sources, target, store, sources, target, store, sources, store, sources]
        );
    },

    async deleteSources(store, sources, connection = db) {
        const [r] = await connection.query(
            'DELETE FROM global_stocks WHERE store_id=? AND id IN (?)',
            [store, sources]
        );
        if (r.affectedRows !== sources.length) throw Error('Barang sumber gagal dihapus.');
    },
};

module.exports = GlobalStock;
