const pool = require('../config/db');
const Schema = require('./Schema');
const { conflict } = require('../utils/globalStockNumbers');

function forConnection(db = pool) {
    const schema = new Schema(db),
        rows = async (sql, args = []) => (await db.query(sql, args))[0],
        one = async (sql, args = []) => (await rows(sql, args))[0] || null,
        execute = async (sql, args) => {
            await db.query(sql, args);
            return true;
        };
    const monthRange = (pattern) => {
        const month = pattern.slice(0, 7);
        return [
            month + '-01',
            month +
                '-' +
                new Date(
                    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)
                ).getUTCDate(),
        ];
    };
    async function catalogColumns(alias, prefix = '') {
        return (await schema.has('global_stocks', 'variant', 'unit_type'))
            ? `${alias}.variant AS ${prefix}variant,${alias}.unit_type AS ${prefix}unit_type`
            : `${alias}.size AS ${prefix}size`;
    }
    async function masterColumn() {
        return (await schema.has('global_stocks', 'global_stock_master_id'))
            ? 'gs.global_stock_master_id'
            : 'NULL AS global_stock_master_id';
    }
    function catalogRows(data, prefix = '') {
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
    }
    async function getGlobalStocksByStoreId(id, store, lock = false) {
        return (
            catalogRows(
                await rows(
                    `SELECT gs.id,gs.name,${await catalogColumns('gs')},${await masterColumn()},gs.price,gsc.name AS cat_name FROM global_stocks gs JOIN global_stock_categories gsc ON gs.global_stock_category_id=gsc.id WHERE gs.id=? AND gs.store_id=?${lock ? ' FOR UPDATE' : ''}`,
                    [id, store]
                )
            )[0] || null
        );
    }
    async function getOtherStoresStocks(store) {
        return catalogRows(
            await rows(
                `SELECT gs.id,gs.store_id,gs.name,${await catalogColumns('gs')},${await masterColumn()},gsc.name AS category_name,gs.price FROM global_stocks gs JOIN global_stock_categories gsc ON gs.global_stock_category_id=gsc.id WHERE gs.store_id!=? ORDER BY gsc.name ASC,gs.name ASC`,
                [store]
            )
        );
    }
    async function getStockByStoreId(store) {
        return catalogRows(
            await rows(
                `SELECT gs.id,gs.store_id,gs.name,${await catalogColumns('gs')},${await masterColumn()},gsc.name AS category_name,gs.price FROM global_stocks gs JOIN global_stock_categories gsc ON gs.global_stock_category_id=gsc.id WHERE gs.store_id=? ORDER BY gsc.name ASC,gs.name ASC`,
                [store]
            )
        );
    }
    async function getStocks(store) {
        const variant = (await schema.has('global_stocks', 'variant', 'unit_type'))
            ? 'gs.variant'
            : 'gs.size';
        return catalogRows(
            await rows(
                `SELECT gs.*,gsc.name AS category_name FROM global_stocks gs JOIN global_stock_categories gsc ON gsc.id=gs.global_stock_category_id WHERE gs.store_id=? ORDER BY gsc.name ASC,gs.name ASC,${variant} ASC`,
                [store]
            )
        );
    }
    async function getDeliveries(store, pattern) {
        const [start, end] = monthRange(pattern);
        return catalogRows(
            await rows(
                `SELECT d.id,d.qty,d.date,s_from.name AS from_store,s_to.name AS to_store,d.to_store_id,gs_from.name AS item_name,${await catalogColumns('gs_from', 'item_')},gs_from.price,d.store_id AS sender_id FROM global_stock_deliveries d JOIN stores s_from ON d.store_id=s_from.store_id JOIN stores s_to ON d.to_store_id=s_to.store_id JOIN global_stocks gs_from ON d.global_stock_id=gs_from.id WHERE (d.store_id=? OR d.to_store_id=?) AND d.date>=? AND d.date<=? ORDER BY d.date ASC,d.id ASC`,
                [store, store, start, end]
            ),
            'item_'
        );
    }
    async function getMasterDestination(store, master) {
        const data = await rows(
            'SELECT id FROM global_stocks WHERE store_id=? AND global_stock_master_id=? ORDER BY id FOR UPDATE',
            [store, master]
        );
        if (data.length !== 1)
            throw conflict(
                'Master stok opname belum terhubung dengan tepat pada cabang tujuan. Hubungkan melalui Center > Master Stok Opname.'
            );
        return Number(data[0].id);
    }
    async function getDailyStock(stock, store, date, direction = null) {
        const columns =
                direction === 'in' ? 'id,stock_in' : direction === 'out' ? 'id,stock_out' : 'id',
            data = await rows(
                `SELECT ${columns} FROM global_stock_daily_values WHERE global_stock_id=? AND store_id=? AND date=?`,
                [stock, store, date]
            );
        if (data.length > 1)
            throw conflict(
                'Ada data stok harian ganda untuk barang dan tanggal ini. Periksa data sebelum melanjutkan.'
            );
        return data[0] || null;
    }
    async function getStore(id) {
        return one(`SELECT store_id FROM stores WHERE store_id = ?`, [id]);
    }
    async function getAvailableStores(store_id) {
        return rows(`SELECT store_id, name FROM stores WHERE store_id != ? ORDER BY name ASC`, [
            store_id,
        ]);
    }
    async function getCategories(store_id) {
        return rows(
            `
            SELECT *
            FROM global_stock_categories
            WHERE store_id = ?
            ORDER BY name ASC
        `,
            [store_id]
        );
    }
    async function getMonthlyValues(store_id, selected_month) {
        return rows(
            `SELECT m.global_stock_id, m.month_year,
            CASE WHEN m.month_year = ? THEN m.initial_stock ELSE m.final_stock END AS initial_stock, m.final_stock
            FROM global_stock_monthly_values m
            JOIN (SELECT global_stock_id, MAX(month_year) AS latest_month
                FROM global_stock_monthly_values WHERE store_id = ? AND month_year <= ? GROUP BY global_stock_id) latest
                ON latest.global_stock_id = m.global_stock_id AND latest.latest_month = m.month_year
            WHERE m.store_id = ?`,
            [selected_month, store_id, selected_month, store_id]
        );
    }
    async function getDailyValues(store_id, selected_month_param) {
        const [start, end] = monthRange(selected_month_param);
        return rows(
            `
            SELECT global_stock_id, DAY(date) as day_date, stock_in, stock_out
            FROM global_stock_daily_values
            WHERE store_id = ? AND date >= ? AND date <= ?
        `,
            [store_id, start, end]
        );
    }
    async function getTransferDailyTotals(store_id, month_pattern) {
        const [start, end] = monthRange(month_pattern);
        return rows(
            `SELECT global_stock_id, DAY(date) AS day_date, 0 AS stock_in, SUM(CAST(qty AS DECIMAL(18,4))) AS stock_out
            FROM global_stock_deliveries WHERE store_id = ? AND date >= ? AND date <= ? GROUP BY global_stock_id, DAY(date)
            UNION ALL
            SELECT to_global_stock_id AS global_stock_id, DAY(date) AS day_date, SUM(CAST(qty AS DECIMAL(18,4))) AS stock_in, 0 AS stock_out
            FROM global_stock_deliveries WHERE to_store_id = ? AND date >= ? AND date <= ? GROUP BY to_global_stock_id, DAY(date)`,
            [store_id, start, end, store_id, start, end]
        );
    }
    async function getTransferTotals(stock_id, store_id, date) {
        return one(
            `SELECT
            COALESCE(SUM(CASE WHEN to_store_id = ? AND to_global_stock_id = ? THEN CAST(qty AS DECIMAL(18,4)) ELSE 0 END), 0) AS stock_in,
            COALESCE(SUM(CASE WHEN store_id = ? AND global_stock_id = ? THEN CAST(qty AS DECIMAL(18,4)) ELSE 0 END), 0) AS stock_out
            FROM global_stock_deliveries WHERE date = ?
                AND ((store_id = ? AND global_stock_id = ?) OR (to_store_id = ? AND to_global_stock_id = ?))`,
            [store_id, stock_id, store_id, stock_id, date, store_id, stock_id, store_id, stock_id]
        );
    }
    async function lockTransferStores(source, destination) {
        return rows(
            `SELECT store_id FROM stores WHERE store_id IN (?, ?) ORDER BY store_id FOR UPDATE`,
            [source, destination]
        );
    }
    async function createDelivery(store_id, to_store_id, stock_id, to_stock_id, qty, date) {
        return execute(
            `INSERT INTO global_stock_deliveries (store_id, to_store_id, global_stock_id, to_global_stock_id, qty, date) VALUES (?, ?, ?, ?, ?, ?)`,
            [store_id, to_store_id, stock_id, to_stock_id, qty, date]
        );
    }
    async function updateDailyStockIn(id, quantity) {
        return execute(`UPDATE global_stock_daily_values SET stock_in = ? WHERE id = ?`, [
            quantity,
            id,
        ]);
    }
    async function createDailyStockIn(stock_id, store_id, quantity, date) {
        return execute(
            `INSERT INTO global_stock_daily_values (global_stock_id, store_id, stock_in, stock_out, date) VALUES (?, ?, ?, 0, ?)`,
            [stock_id, store_id, quantity, date]
        );
    }
    async function updateDailyStockOut(id, quantity) {
        return execute(`UPDATE global_stock_daily_values SET stock_out = ? WHERE id = ?`, [
            quantity,
            id,
        ]);
    }
    async function createDailyStockOut(stock_id, store_id, quantity, date) {
        return execute(
            `INSERT INTO global_stock_daily_values (global_stock_id, store_id, stock_in, stock_out, date) VALUES (?, ?, 0, ?, ?)`,
            [stock_id, store_id, quantity, date]
        );
    }
    async function updateDailyStock(id, stock_in, stock_out) {
        return execute(
            `UPDATE global_stock_daily_values SET stock_in = ?, stock_out = ? WHERE id = ?`,
            [stock_in, stock_out, id]
        );
    }
    async function createDailyStock(stock_id, store_id, stock_in, stock_out, date) {
        return execute(
            `INSERT INTO global_stock_daily_values (global_stock_id, store_id, stock_in, stock_out, date) VALUES (?, ?, ?, ?, ?)`,
            [stock_id, store_id, stock_in, stock_out, date]
        );
    }
    async function getPreviousMonthlyValue(stock_id, store_id, month) {
        return one(
            `SELECT final_stock FROM global_stock_monthly_values WHERE global_stock_id = ? AND store_id = ? AND month_year < ? ORDER BY month_year DESC LIMIT 1`,
            [stock_id, store_id, month]
        );
    }
    async function getMonthlyValue(stock_id, store_id, month) {
        return one(
            `SELECT id FROM global_stock_monthly_values WHERE global_stock_id = ? AND store_id = ? AND month_year = ?`,
            [stock_id, store_id, month]
        );
    }
    async function createMonthlyValue(stock_id, store_id, month, initial) {
        return execute(
            `INSERT INTO global_stock_monthly_values (global_stock_id, store_id, month_year, initial_stock, final_stock) VALUES (?, ?, ?, ?, ?)`,
            [stock_id, store_id, month, initial, initial]
        );
    }
    async function getMonthlyValuesFrom(stock_id, store_id, month) {
        return rows(
            `SELECT id, month_year, initial_stock, ${(await schema.has('global_stock_monthly_values', 'opening_adjustment')) ? 'opening_adjustment' : '0 AS opening_adjustment'} FROM global_stock_monthly_values WHERE global_stock_id = ? AND store_id = ? AND month_year >= ? ORDER BY month_year ASC`,
            [stock_id, store_id, month]
        );
    }
    async function updateMonthlyInitial(id, initial) {
        return execute(`UPDATE global_stock_monthly_values SET initial_stock = ? WHERE id = ?`, [
            initial,
            id,
        ]);
    }
    async function getMonthlyMovementTotals(stock_id, store_id, month_pattern) {
        const [start, end] = monthRange(month_pattern);
        return one(
            `SELECT SUM(CAST(stock_in AS DECIMAL(18,4))) as sm, SUM(CAST(stock_out AS DECIMAL(18,4))) as sk FROM global_stock_daily_values WHERE global_stock_id = ? AND store_id = ? AND date >= ? AND date <= ?`,
            [stock_id, store_id, start, end]
        );
    }
    async function updateMonthlyFinal(id, final) {
        return execute(`UPDATE global_stock_monthly_values SET final_stock = ? WHERE id = ?`, [
            final,
            id,
        ]);
    }
    async function updateCurrentStock(id, store_id) {
        return execute(
            `UPDATE global_stocks SET current_stock = (SELECT final_stock FROM global_stock_monthly_values
            WHERE global_stock_id = ? AND store_id = ? ORDER BY month_year DESC LIMIT 1) WHERE id = ? AND store_id = ?`,
            [id, store_id, id, store_id]
        );
    }
    return {
        getStore,
        getAvailableStores,
        getCategories,
        getMonthlyValues,
        getDailyValues,
        getTransferDailyTotals,
        getTransferTotals,
        lockTransferStores,
        createDelivery,
        updateDailyStockIn,
        createDailyStockIn,
        updateDailyStockOut,
        createDailyStockOut,
        updateDailyStock,
        createDailyStock,
        getPreviousMonthlyValue,
        getMonthlyValue,
        createMonthlyValue,
        getMonthlyValuesFrom,
        updateMonthlyInitial,
        getMonthlyMovementTotals,
        updateMonthlyFinal,
        updateCurrentStock,
        getGlobalStocksByStoreId,
        getOtherStoresStocks,
        getStockByStoreId,
        getStocks,
        getDeliveries,
        getMasterDestination,
        getDailyStock,
    };
}

module.exports = {
    ...forConnection(),
    forConnection,
};
