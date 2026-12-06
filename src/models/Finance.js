const pool = require('../config/db');
function forConnection(db = pool) {
  async function getPaymentsForFinance(start, end) {
    const [rows] = await db.query('SELECT * FROM payment WHERE date BETWEEN ? AND ?', [start, end]);
    return rows;
  }
  async function getOrderSystemsByIds(store, ids) {
    if (!ids.length) return [];
    const [rows] = await db.query('SELECT order_id,system FROM orders WHERE order_id IN (?) AND store_id=?', [ids, store]);
    return rows;
  }
  async function getFinanceBalanceByDate(store, date) {
    const [[row]] = await db.query('SELECT saldo FROM finance WHERE store_id=? AND date=? LIMIT 1', [store, date]);
    return row?.saldo ?? 0;
  }
  async function saveAutomaticIncome(store, information, nominal, date) {
    const [[row]] = await db.query('SELECT income_id,nominal FROM income WHERE store_id=? AND information=? AND DATE(date)=? LIMIT 1', [store, information, date]);
    if (row) await db.query('UPDATE income SET nominal=? WHERE income_id=?', [nominal, row.income_id]);else await db.query('INSERT INTO income (store_id,information,nominal,date) VALUES (?,?,?,?)', [store, information, nominal, date]);
    return true;
  }
  async function getOtherIncomeTotal(store, date) {
    const [[row]] = await db.query("SELECT IFNULL(SUM(nominal),0) AS nominal FROM income WHERE store_id=? AND DATE(date)=? AND information NOT LIKE 'INPUT SALDO OTOMATIS%'", [store, date]);
    return row.nominal;
  }
  async function getExpenditureTotal(store, date) {
    const [[row]] = await db.query('SELECT IFNULL(SUM(nominal),0) AS nominal FROM expenditures WHERE store_id=? AND DATE(date)=?', [store, date]);
    return row.nominal;
  }
  async function saveDailyFinance(data) {
    const [[row]] = await db.query('SELECT COUNT(*) AS total FROM finance WHERE store_id=? AND date=?', [data.store_id, data.date]);
    if (Number(row.total) > 0) await db.query('UPDATE finance SET omset_offline=?,omset_online=?,saldo=?,transfer=?,expenditure=? WHERE store_id=? AND date=?', [data.omset_offline, data.omset_online, data.saldo, data.transfer, data.expenditure, data.store_id, data.date]);else await db.query('INSERT INTO finance (store_id,omset_offline,omset_online,saldo,transfer,expenditure,date) VALUES (?,?,?,?,?,?,?)', [data.store_id, data.omset_offline, data.omset_online, data.saldo, data.transfer, data.expenditure, data.date]);
    return true;
  }
  async function createTf(data) {
    const [result] = await db.query('INSERT INTO transfers (order_id, store_id, img, date) VALUES (?, ?, ?, ?)', [data.order_id, data.store_id, data.pictureName, data.date]);
    return result.affectedRows > 0;
  }
  async function getTfById(id) {
    const [rows] = await db.query('SELECT * FROM transfers WHERE transfer_id = ?', [id]);
    return rows[0] || null;
  }
  async function deleteTf(id) {
    const [result] = await db.query('DELETE FROM transfers WHERE transfer_id = ?', [id]);
    return result.affectedRows > 0;
  }
  async function getOmsetItemByIntervalDate(storeId, startDate, endDate) {
    const [rows] = await db.query(`SELECT
        p.name AS nama_barang,
        p.unit_type AS satuan,
        COALESCE(
            SUM(
                CASE
                    WHEN p.unit_type = 'M2' AND oi.size LIKE '%x%' THEN
                        oi.quantity * CAST(SUBSTRING_INDEX(oi.size, 'x', 1) AS DECIMAL(10,4)) * CAST(SUBSTRING_INDEX(oi.size, 'x', -1) AS DECIMAL(10,4))
                    WHEN p.unit_type = 'M2' THEN
                        oi.quantity
                    ELSE
                        oi.quantity
                END
            ), 0
        ) AS total_terjual,
        COALESCE(SUM(oi.amount), 0) AS total_omset
     FROM products p
     LEFT JOIN order_items oi ON oi.product_id = p.product_id AND oi.store_id = ?
     LEFT JOIN orders o ON oi.order_id = o.order_id
     WHERE p.store_id = ?
     AND NOT p.unit_type = '~'
     AND (o.date BETWEEN ? AND ?)
     GROUP BY p.product_id
     ORDER BY total_omset DESC`, [storeId, storeId, startDate, endDate]);
    return rows;
  }
  async function getFinanceByIntervalDate(storeId, startDate, endDate) {
    const [rows] = await db.query('SELECT * FROM finance WHERE store_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC', [storeId, startDate, endDate]);
    return rows;
  }
  async function getExpenditureByIntervalDate(storeId, startDate, endDate) {
    const [rows] = await db.query('SELECT * FROM expenditures WHERE store_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC', [storeId, startDate, endDate]);
    return rows;
  }
  async function getIncomeByIntervalDate(storeId, startDate, endDate) {
    const [rows] = await db.query('SELECT * FROM income WHERE store_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC', [storeId, startDate, endDate]);
    return rows;
  }
  async function createExpenditure(data) {
    const [result] = await db.query('INSERT INTO expenditures (store_id, information, nominal, img, date) VALUES (?, ?, ?, ?, ?)', [data.store_id, data.information, data.nominal, data.img, data.date]);
    return result.affectedRows > 0;
  }
  async function createIncome(data) {
    const [result] = await db.query('INSERT INTO income (store_id, information, nominal, date) VALUES (?, ?, ?, ?)', [data.store_id, data.information, data.nominal, data.date]);
    return result.affectedRows > 0;
  }
  async function updateExpenditure(data) {
    const [result] = await db.query('UPDATE expenditures SET nominal = ?, information = ? WHERE expenditure_id = ?', [data.nominal, data.information, data.expenditure_id]);
    return result.affectedRows > 0;
  }
  async function updateIncome(data) {
    const [result] = await db.query('UPDATE income SET nominal = ?, information = ? WHERE income_id = ?', [data.nominal, data.information, data.income_id]);
    return result.affectedRows > 0;
  }
  async function deleteExpenditure(id, storeId) {
    const [result] = await db.query('DELETE FROM expenditures WHERE expenditure_id = ? AND store_id = ?', [id, storeId]);
    return result.affectedRows > 0;
  }
  async function deleteIncome(id, storeId) {
    const [result] = await db.query('DELETE FROM income WHERE income_id = ? AND store_id = ?', [id, storeId]);
    return result.affectedRows > 0;
  }
  async function getExpenditureById(id) {
    const [rows] = await db.query('SELECT * FROM expenditures WHERE expenditure_id = ?', [id]);
    return rows[0] || null;
  }
  return {
    getPaymentsForFinance,
    getOrderSystemsByIds,
    getFinanceBalanceByDate,
    saveAutomaticIncome,
    getOtherIncomeTotal,
    getExpenditureTotal,
    saveDailyFinance,
    createTf,
    getTfById,
    deleteTf,
    getOmsetItemByIntervalDate,
    getFinanceByIntervalDate,
    getExpenditureByIntervalDate,
    getIncomeByIntervalDate,
    createExpenditure,
    createIncome,
    updateExpenditure,
    updateIncome,
    deleteExpenditure,
    deleteIncome,
    getExpenditureById
  };
}
module.exports = {
  ...forConnection(),
  forConnection
};
