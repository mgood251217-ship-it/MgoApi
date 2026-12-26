const db = require('../config/db');
const Schema = require('./Schema');
const ProductPriceTier = require('./ProductPriceTier');

const Finance = {
    async getPaymentsForFinance(start, end, connection = db) {
        const [rows] = await connection.query('SELECT * FROM payment WHERE date BETWEEN ? AND ?', [
            start,
            end,
        ]);
        return rows;
    },

    async getOrderSystemsByIds(store, ids, connection = db) {
        if (!ids.length) return [];
        const [rows] = await connection.query(
            'SELECT order_id,system FROM orders WHERE order_id IN (?) AND store_id=?',
            [ids, store]
        );
        return rows;
    },

    async getFinanceBalanceByDate(store, date, connection = db) {
        const [[row]] = await connection.query(
            'SELECT saldo FROM finance WHERE store_id=? AND date=? LIMIT 1',
            [store, date]
        );
        return row?.saldo ?? 0;
    },

    async saveAutomaticIncome(store, information, nominal, date, connection = db) {
        const [[row]] = await connection.query(
            'SELECT income_id,nominal FROM income WHERE store_id=? AND information=? AND DATE(date)=? LIMIT 1',
            [store, information, date]
        );
        if (row)
            await connection.query('UPDATE income SET nominal=? WHERE income_id=?', [
                nominal,
                row.income_id,
            ]);
        else
            await connection.query(
                'INSERT INTO income (store_id,information,nominal,date) VALUES (?,?,?,?)',
                [store, information, nominal, date]
            );
        return true;
    },

    async getOtherIncomeTotal(store, date, connection = db) {
        const [[row]] = await connection.query(
            "SELECT IFNULL(SUM(nominal),0) AS nominal FROM income WHERE store_id=? AND DATE(date)=? AND information NOT LIKE 'INPUT SALDO OTOMATIS%'",
            [store, date]
        );
        return row.nominal;
    },

    async getExpenditureTotal(store, date, connection = db) {
        const [[row]] = await connection.query(
            'SELECT IFNULL(SUM(nominal),0) AS nominal FROM expenditures WHERE store_id=? AND DATE(date)=?',
            [store, date]
        );
        return row.nominal;
    },

    async saveDailyFinance(data, connection = db) {
        const [[row]] = await connection.query(
            'SELECT COUNT(*) AS total FROM finance WHERE store_id=? AND date=?',
            [data.store_id, data.date]
        );
        if (Number(row.total) > 0)
            await connection.query(
                'UPDATE finance SET omset_offline=?,omset_online=?,saldo=?,transfer=?,expenditure=? WHERE store_id=? AND date=?',
                [
                    data.omset_offline,
                    data.omset_online,
                    data.saldo,
                    data.transfer,
                    data.expenditure,
                    data.store_id,
                    data.date,
                ]
            );
        else
            await connection.query(
                'INSERT INTO finance (store_id,omset_offline,omset_online,saldo,transfer,expenditure,date) VALUES (?,?,?,?,?,?,?)',
                [
                    data.store_id,
                    data.omset_offline,
                    data.omset_online,
                    data.saldo,
                    data.transfer,
                    data.expenditure,
                    data.date,
                ]
            );
        return true;
    },

    async createTf(data, connection = db) {
        await connection.query(
            'INSERT INTO transfers (order_id, store_id, img, date) VALUES (?, ?, ?, ?)',
            [data.order_id, data.store_id, data.pictureName, data.date]
        );
        return true;
    },

    async getTfById(id, store = null, connection = db) {
        const [rows] = await connection.query(
            'SELECT * FROM transfers WHERE transfer_id = ?' +
                (store === null ? '' : ' AND store_id=?'),
            store === null ? [Number(id)] : [Number(id), store]
        );
        return rows[0] || null;
    },

    async deleteTf(id, store = null, connection = db) {
        await connection.query(
            'DELETE FROM transfers WHERE transfer_id = ?' +
                (store === null ? '' : ' AND store_id=?'),
            store === null ? [Number(id)] : [Number(id), store]
        );
        return true;
    },

    async getOmsetItemByIntervalDate(
        store,
        start,
        end,
        connection = db,
        schema = new Schema(connection)
    ) {
        const [rows] = await connection.query(
            `SELECT p.name AS nama_barang,p.unit_type AS satuan,COALESCE(SUM(CASE
      WHEN p.unit_type='KG' AND UPPER(TRIM(oi.size)) REGEXP '^[0-9]+([.][0-9]+)?[[:space:]]*KG$' THEN oi.quantity*CAST(TRIM(SUBSTRING_INDEX(UPPER(oi.size),'KG',1)) AS DECIMAL(15,4))
      WHEN p.unit_type='M' AND oi.size LIKE '%x%' THEN oi.quantity*CAST(SUBSTRING_INDEX(oi.size,'x',1) AS DECIMAL(10,4))*CAST(SUBSTRING_INDEX(oi.size,'x',-1) AS DECIMAL(10,4))
      ELSE oi.quantity END),0) AS total_terjual,COALESCE(SUM(oi.amount),0) AS total_omset
      FROM products p INNER JOIN order_items oi ON oi.product_id=p.product_id AND oi.store_id=? INNER JOIN orders o ON oi.order_id=o.order_id AND o.store_id=?
      WHERE p.store_id=? AND p.track_stock=1 AND DATE(o.date) BETWEEN ? AND ? GROUP BY p.product_id ORDER BY total_omset DESC`,
            [store, store, store, start, end]
        );
        if (!(await ProductPriceTier.isAvailable(connection, schema))) return rows;
        const [finishing] = await connection.query(
            `SELECT oi.judul AS nama_barang,JSON_UNQUOTE(JSON_EXTRACT(oi.tier_price_data,'$.standalone_finishing.unit_type')) AS satuan,
      SUM(oi.quantity*COALESCE(JSON_EXTRACT(oi.tier_price_data,'$.factor'),1)) AS total_terjual,SUM(oi.amount) AS total_omset
      FROM order_items oi JOIN orders o ON o.order_id=oi.order_id AND o.store_id=oi.store_id WHERE oi.store_id=? AND oi.product_id IS NULL AND DATE(o.date) BETWEEN ? AND ?
      AND JSON_EXTRACT(IF(JSON_VALID(oi.tier_price_data),oi.tier_price_data,'{}'),'$.standalone_finishing') IS NOT NULL GROUP BY oi.finishing,oi.judul,satuan`,
            [store, start, end]
        );
        return rows.concat(finishing).sort((a, b) => Number(b.total_omset) - Number(a.total_omset));
    },

    async getExpenditureCategories(connection = db) {
        const [rows] = await connection.query('SELECT * FROM expenditure_categories');
        return rows.map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([name, value]) => [
                    name,
                    typeof value === 'number' || typeof value === 'bigint' ? String(value) : value,
                ])
            )
        );
    },

    async getFinanceByIntervalDate(storeId, startDate, endDate, connection = db) {
        const [rows] = await connection.query(
            'SELECT * FROM finance WHERE store_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC',
            [storeId, startDate, endDate]
        );
        return rows;
    },

    async getExpenditureByIntervalDate(storeId, startDate, endDate, connection = db) {
        const [rows] = await connection.query(
            "SELECT e.*,CASE WHEN e.expenditure_category_id=0 THEN 'Lainnya' ELSE ec.name END AS expenditure_category_name FROM expenditures e LEFT JOIN expenditure_categories ec ON ec.id=e.expenditure_category_id WHERE e.store_id=? AND e.date BETWEEN ? AND ? ORDER BY e.date ASC",
            [storeId, startDate, endDate]
        );
        return rows;
    },

    async getIncomeByIntervalDate(storeId, startDate, endDate, connection = db) {
        const [rows] = await connection.query(
            'SELECT * FROM income WHERE store_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC',
            [storeId, startDate, endDate]
        );
        return rows;
    },

    async createExpenditure(data, connection = db) {
        await connection.query(
            'INSERT INTO expenditures (store_id, information, nominal, img, date, expenditure_category_id) VALUES (?, ?, ?, ?, ?, ?)',
            [
                data.store_id,
                data.information,
                data.nominal,
                data.img,
                data.date,
                data.expenditure_category_id,
            ]
        );
        return true;
    },

    async createIncome(data, connection = db) {
        await connection.query(
            'INSERT INTO income (store_id, information, nominal, date) VALUES (?, ?, ?, ?)',
            [data.store_id, data.information, data.nominal, data.date]
        );
        return true;
    },

    async updateExpenditure(data, connection = db) {
        await connection.query(
            'UPDATE expenditures SET nominal = ?, information = ? WHERE expenditure_id = ?',
            [data.nominal, data.information, data.expenditure_id]
        );
        return true;
    },

    async updateIncome(data, connection = db) {
        await connection.query(
            'UPDATE income SET nominal = ?, information = ? WHERE income_id = ?',
            [data.nominal, data.information, data.income_id]
        );
        return true;
    },

    async deleteExpenditure(id, storeId, connection = db) {
        await connection.query(
            'DELETE FROM expenditures WHERE expenditure_id = ? AND store_id = ?',
            [id, storeId]
        );
        return true;
    },

    async deleteIncome(id, storeId, connection = db) {
        await connection.query('DELETE FROM income WHERE income_id = ? AND store_id = ?', [
            id,
            storeId,
        ]);
        return true;
    },

    async getExpenditureById(id, connection = db) {
        const [rows] = await connection.query(
            'SELECT * FROM expenditures WHERE expenditure_id = ?',
            [id]
        );
        return rows[0] || null;
    },
};

module.exports = Finance;
