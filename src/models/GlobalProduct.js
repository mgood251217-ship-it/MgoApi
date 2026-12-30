const pool = require('../config/db');

const GlobalProduct = {
    async pricesForProducts(productIds, storeId) {
        const ids = [...new Set(productIds.map(Number))];
        if (!ids.length) return [];

        const marks = ids.map(() => '?').join(',');
        const [rows] = await pool.query(
            `SELECT p.product_id,
      g.maklun_price AS reasonable_price, g.failed_price AS failed_price
    FROM products p JOIN global_products g ON g.id = p.global_product_id
    WHERE p.store_id = ? AND p.product_id IN (${marks})`,
            [storeId, ...ids]
        );
        return rows;
    },
};

module.exports = GlobalProduct;
