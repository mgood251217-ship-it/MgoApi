const db = require('../config/db');
const Schema = require('./Schema');
const { conflict } = require('../utils/globalStockNumbers');

const schemas = new WeakMap();

const GlobalStock = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    monthRange(pattern) {
        const month = pattern.slice(0, 7);
        return [
            month + '-01',
            month +
                '-' +
                new Date(
                    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)
                ).getUTCDate(),
        ];
    },

    async catalogColumns(
        alias,
        prefix = '',
        connection = db,
        schema = GlobalStock.schemaFor(connection)
    ) {
        return (await schema.has('global_stocks', 'variant', 'unit_type'))
            ? `${alias}.variant AS ${prefix}variant,${alias}.unit_type AS ${prefix}unit_type`
            : `${alias}.size AS ${prefix}size`;
    },

    async masterColumn(connection = db, schema = GlobalStock.schemaFor(connection)) {
        return (await schema.has('global_stocks', 'global_stock_master_id'))
            ? 'gs.global_stock_master_id'
            : 'NULL AS global_stock_master_id';
    },

    catalogRows(data, prefix = '') {
        const units = {
            ROLL: 'ROLL',
            PCS: 'PCS',
            LEMBAR: 'LEMBAR',
            RIM: 'RIM',
            SET: 'SET',
            PAK: 'PAK',
            PACK: 'PAK',
            BOX: 'BOX',
            BOTOL: 'BOTOL',
            KG: 'KG',
            GRAM: 'GRAM',
            LITER: 'LITER',
            LITRE: 'LITER',
            ML: 'ML',
            METER: 'M',
        };
        for (const row of data) {
            const size = String(row[prefix + 'size'] ?? '').trim(),
                unit = Object.hasOwn(units, size.toUpperCase()) ? units[size.toUpperCase()] : null;
            let variant = String(
                row[prefix + 'variant'] ?? (unit || size === '-' ? '' : size)
            ).trim();
            if (variant === '-') variant = '';
            row[prefix + 'variant'] = variant;
            row[prefix + 'unit_type'] =
                String(row[prefix + 'unit_type'] ?? unit ?? 'PCS')
                    .trim()
                    .toUpperCase() || 'PCS';
            row[prefix + 'size'] = variant || row[prefix + 'unit_type'];
        }
        return data;
    },

    async getGlobalStocksByStoreId(
        id,
        store,
        lock = false,
        connection = db,
        schema = GlobalStock.schemaFor(connection)
    ) {
        const [rows] = await connection.query(
            `SELECT gs.id,gs.name,${await GlobalStock.catalogColumns('gs', '', connection, schema)},${await GlobalStock.masterColumn(connection, schema)},gs.price,gsc.name AS cat_name FROM global_stocks gs JOIN global_stock_categories gsc ON gs.global_stock_category_id=gsc.id WHERE gs.id=? AND gs.store_id=?${lock ? ' FOR UPDATE' : ''}`,
            [id, store]
        );
        return GlobalStock.catalogRows(rows)[0] || null;
    },

    async getOtherStoresStocks(store, connection = db, schema = GlobalStock.schemaFor(connection)) {
        const [rows] = await connection.query(
            `SELECT gs.id,gs.store_id,gs.name,${await GlobalStock.catalogColumns('gs', '', connection, schema)},${await GlobalStock.masterColumn(connection, schema)},gsc.name AS category_name,gs.price FROM global_stocks gs JOIN global_stock_categories gsc ON gs.global_stock_category_id=gsc.id WHERE gs.store_id!=? ORDER BY gsc.name ASC,gs.name ASC`,
            [store]
        );
        return GlobalStock.catalogRows(rows);
    },

    async getStockByStoreId(store, connection = db, schema = GlobalStock.schemaFor(connection)) {
        const [rows] = await connection.query(
            `SELECT gs.id,gs.store_id,gs.name,${await GlobalStock.catalogColumns('gs', '', connection, schema)},${await GlobalStock.masterColumn(connection, schema)},gsc.name AS category_name,gs.price FROM global_stocks gs JOIN global_stock_categories gsc ON gs.global_stock_category_id=gsc.id WHERE gs.store_id=? ORDER BY gsc.name ASC,gs.name ASC`,
            [store]
        );
        return GlobalStock.catalogRows(rows);
    },

    async getStocks(store, connection = db, schema = GlobalStock.schemaFor(connection)) {
        const variant = (await schema.has('global_stocks', 'variant', 'unit_type'))
            ? 'gs.variant'
            : 'gs.size';
        const [rows] = await connection.query(
            `SELECT gs.*,gsc.name AS category_name FROM global_stocks gs JOIN global_stock_categories gsc ON gsc.id=gs.global_stock_category_id WHERE gs.store_id=? ORDER BY gsc.name ASC,gs.name ASC,${variant} ASC`,
            [store]
        );
        return GlobalStock.catalogRows(rows);
    },

    async getDeliveries(
        store,
        pattern,
        connection = db,
        schema = GlobalStock.schemaFor(connection)
    ) {
        const [start, end] = GlobalStock.monthRange(pattern);
        const [rows] = await connection.query(
            `SELECT d.id,d.qty,d.date,s_from.name AS from_store,s_to.name AS to_store,d.to_store_id,gs_from.name AS item_name,${await GlobalStock.catalogColumns('gs_from', 'item_', connection, schema)},gs_from.price,d.store_id AS sender_id FROM global_stock_deliveries d JOIN stores s_from ON d.store_id=s_from.store_id JOIN stores s_to ON d.to_store_id=s_to.store_id JOIN global_stocks gs_from ON d.global_stock_id=gs_from.id WHERE (d.store_id=? OR d.to_store_id=?) AND d.date>=? AND d.date<=? ORDER BY d.date ASC,d.id ASC`,
            [store, store, start, end]
        );
        return GlobalStock.catalogRows(rows, 'item_');
    },

    async getMasterDestination(store, master, connection = db) {
        const [data] = await connection.query(
            'SELECT id FROM global_stocks WHERE store_id=? AND global_stock_master_id=? ORDER BY id FOR UPDATE',
            [store, master]
        );
        if (data.length !== 1)
            throw conflict(
                'Master stok opname belum terhubung dengan tepat pada cabang tujuan. Hubungkan melalui Center > Master Stok Opname.'
            );
        return Number(data[0].id);
    },

    async getDailyStock(stock, store, date, direction = null, connection = db) {
        const columns =
            direction === 'in' ? 'id,stock_in' : direction === 'out' ? 'id,stock_out' : 'id';
        const [data] = await connection.query(
            `SELECT ${columns} FROM global_stock_daily_values WHERE global_stock_id=? AND store_id=? AND date=?`,
            [stock, store, date]
        );
        if (data.length > 1)
            throw conflict(
                'Ada data stok harian ganda untuk barang dan tanggal ini. Periksa data sebelum melanjutkan.'
            );
        return data[0] || null;
    },

    async getStore(id, connection = db) {
        const [[row]] = await connection.query('SELECT store_id FROM stores WHERE store_id = ?', [
            id,
        ]);
        return row || null;
    },

    async getAvailableStores(store_id, connection = db) {
        const [rows] = await connection.query(
            'SELECT store_id, name FROM stores WHERE store_id != ? ORDER BY name ASC',
            [store_id]
        );
        return rows;
    },

    async getCategories(store_id, connection = db) {
        const [rows] = await connection.query(
            `
            SELECT *
            FROM global_stock_categories
            WHERE store_id = ?
            ORDER BY name ASC
        `,
            [store_id]
        );
        return rows;
    },

    async getMonthlyValues(store_id, selected_month, connection = db) {
        const [rows] = await connection.query(
            `SELECT m.global_stock_id, m.month_year,
            CASE WHEN m.month_year = ? THEN m.initial_stock ELSE m.final_stock END AS initial_stock, m.final_stock
            FROM global_stock_monthly_values m
            JOIN (SELECT global_stock_id, MAX(month_year) AS latest_month
                FROM global_stock_monthly_values WHERE store_id = ? AND month_year <= ? GROUP BY global_stock_id) latest
                ON latest.global_stock_id = m.global_stock_id AND latest.latest_month = m.month_year
            WHERE m.store_id = ?`,
            [selected_month, store_id, selected_month, store_id]
        );
        return rows;
    },

    async getDailyValues(store_id, selected_month_param, connection = db) {
        const [start, end] = GlobalStock.monthRange(selected_month_param);
        const [rows] = await connection.query(
            `
            SELECT global_stock_id, DAY(date) as day_date, stock_in, stock_out
            FROM global_stock_daily_values
            WHERE store_id = ? AND date >= ? AND date <= ?
        `,
            [store_id, start, end]
        );
        return rows;
    },

    async getTransferDailyTotals(store_id, month_pattern, connection = db) {
        const [start, end] = GlobalStock.monthRange(month_pattern);
        const [rows] = await connection.query(
            `SELECT global_stock_id, DAY(date) AS day_date, 0 AS stock_in, SUM(CAST(qty AS DECIMAL(18,4))) AS stock_out
            FROM global_stock_deliveries WHERE store_id = ? AND date >= ? AND date <= ? GROUP BY global_stock_id, DAY(date)
            UNION ALL
            SELECT to_global_stock_id AS global_stock_id, DAY(date) AS day_date, SUM(CAST(qty AS DECIMAL(18,4))) AS stock_in, 0 AS stock_out
            FROM global_stock_deliveries WHERE to_store_id = ? AND date >= ? AND date <= ? GROUP BY to_global_stock_id, DAY(date)`,
            [store_id, start, end, store_id, start, end]
        );
        return rows;
    },

    async getTransferTotals(stock_id, store_id, date, connection = db) {
        const [[row]] = await connection.query(
            `SELECT
            COALESCE(SUM(CASE WHEN to_store_id = ? AND to_global_stock_id = ? THEN CAST(qty AS DECIMAL(18,4)) ELSE 0 END), 0) AS stock_in,
            COALESCE(SUM(CASE WHEN store_id = ? AND global_stock_id = ? THEN CAST(qty AS DECIMAL(18,4)) ELSE 0 END), 0) AS stock_out
            FROM global_stock_deliveries WHERE date = ?
                AND ((store_id = ? AND global_stock_id = ?) OR (to_store_id = ? AND to_global_stock_id = ?))`,
            [store_id, stock_id, store_id, stock_id, date, store_id, stock_id, store_id, stock_id]
        );
        return row || null;
    },

    async lockTransferStores(source, destination, connection = db) {
        const [rows] = await connection.query(
            `SELECT store_id FROM stores WHERE store_id IN (?, ?) ORDER BY store_id FOR UPDATE`,
            [source, destination]
        );
        return rows;
    },

    async createDelivery(store_id, to_store_id, stock_id, to_stock_id, qty, date, connection = db) {
        await connection.query(
            `INSERT INTO global_stock_deliveries (store_id, to_store_id, global_stock_id, to_global_stock_id, qty, date) VALUES (?, ?, ?, ?, ?, ?)`,
            [store_id, to_store_id, stock_id, to_stock_id, qty, date]
        );
        return true;
    },

    async updateDailyStockIn(id, quantity, connection = db) {
        await connection.query(`UPDATE global_stock_daily_values SET stock_in = ? WHERE id = ?`, [
            quantity,
            id,
        ]);
        return true;
    },

    async createDailyStockIn(stock_id, store_id, quantity, date, connection = db) {
        await connection.query(
            `INSERT INTO global_stock_daily_values (global_stock_id, store_id, stock_in, stock_out, date) VALUES (?, ?, ?, 0, ?)`,
            [stock_id, store_id, quantity, date]
        );
        return true;
    },

    async updateDailyStockOut(id, quantity, connection = db) {
        await connection.query(`UPDATE global_stock_daily_values SET stock_out = ? WHERE id = ?`, [
            quantity,
            id,
        ]);
        return true;
    },

    async createDailyStockOut(stock_id, store_id, quantity, date, connection = db) {
        await connection.query(
            `INSERT INTO global_stock_daily_values (global_stock_id, store_id, stock_in, stock_out, date) VALUES (?, ?, 0, ?, ?)`,
            [stock_id, store_id, quantity, date]
        );
        return true;
    },

    async updateDailyStock(id, stock_in, stock_out, connection = db) {
        await connection.query(
            `UPDATE global_stock_daily_values SET stock_in = ?, stock_out = ? WHERE id = ?`,
            [stock_in, stock_out, id]
        );
        return true;
    },

    async createDailyStock(stock_id, store_id, stock_in, stock_out, date, connection = db) {
        await connection.query(
            `INSERT INTO global_stock_daily_values (global_stock_id, store_id, stock_in, stock_out, date) VALUES (?, ?, ?, ?, ?)`,
            [stock_id, store_id, stock_in, stock_out, date]
        );
        return true;
    },

    async getPreviousMonthlyValue(stock_id, store_id, month, connection = db) {
        const [[row]] = await connection.query(
            `SELECT final_stock FROM global_stock_monthly_values WHERE global_stock_id = ? AND store_id = ? AND month_year < ? ORDER BY month_year DESC LIMIT 1`,
            [stock_id, store_id, month]
        );
        return row || null;
    },

    async getMonthlyValue(stock_id, store_id, month, connection = db) {
        const [[row]] = await connection.query(
            `SELECT id FROM global_stock_monthly_values WHERE global_stock_id = ? AND store_id = ? AND month_year = ?`,
            [stock_id, store_id, month]
        );
        return row || null;
    },

    async createMonthlyValue(stock_id, store_id, month, initial, connection = db) {
        await connection.query(
            `INSERT INTO global_stock_monthly_values (global_stock_id, store_id, month_year, initial_stock, final_stock) VALUES (?, ?, ?, ?, ?)`,
            [stock_id, store_id, month, initial, initial]
        );
        return true;
    },

    async getMonthlyValuesFrom(
        stock_id,
        store_id,
        month,
        connection = db,
        schema = GlobalStock.schemaFor(connection)
    ) {
        const [rows] = await connection.query(
            `SELECT id, month_year, initial_stock, ${(await schema.has('global_stock_monthly_values', 'opening_adjustment')) ? 'opening_adjustment' : '0 AS opening_adjustment'} FROM global_stock_monthly_values WHERE global_stock_id = ? AND store_id = ? AND month_year >= ? ORDER BY month_year ASC`,
            [stock_id, store_id, month]
        );
        return rows;
    },

    async updateMonthlyInitial(id, initial, connection = db) {
        await connection.query(
            `UPDATE global_stock_monthly_values SET initial_stock = ? WHERE id = ?`,
            [initial, id]
        );
        return true;
    },

    async getMonthlyMovementTotals(stock_id, store_id, month_pattern, connection = db) {
        const [start, end] = GlobalStock.monthRange(month_pattern);
        const [[row]] = await connection.query(
            `SELECT SUM(CAST(stock_in AS DECIMAL(18,4))) as sm, SUM(CAST(stock_out AS DECIMAL(18,4))) as sk FROM global_stock_daily_values WHERE global_stock_id = ? AND store_id = ? AND date >= ? AND date <= ?`,
            [stock_id, store_id, start, end]
        );
        return row || null;
    },

    async updateMonthlyFinal(id, final, connection = db) {
        await connection.query(
            `UPDATE global_stock_monthly_values SET final_stock = ? WHERE id = ?`,
            [final, id]
        );
        return true;
    },

    async updateCurrentStock(id, store_id, connection = db) {
        await connection.query(
            `UPDATE global_stocks SET current_stock = (SELECT final_stock FROM global_stock_monthly_values
            WHERE global_stock_id = ? AND store_id = ? ORDER BY month_year DESC LIMIT 1) WHERE id = ? AND store_id = ?`,
            [id, store_id, id, store_id]
        );
        return true;
    },
};

module.exports = GlobalStock;
