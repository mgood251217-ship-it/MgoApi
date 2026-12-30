const pool = require('../config/db');

const tables = new Set([
    'product_package',
    'product_laser_conversion',
    'product_bundles',
    'product_variants',
]);

module.exports = async function countProducts(table, store, ids) {
    if (!tables.has(table)) throw Error('Tabel katalog tidak valid.');
    if (!ids.length) return {};
    const [rows] = await pool.query(
        `SELECT product_id,COUNT(*) AS total FROM ${table} WHERE store_id=? AND product_id IN (?) GROUP BY product_id`,
        [store, ids]
    );
    return Object.fromEntries(rows.map((row) => [row.product_id, Number(row.total)]));
};
