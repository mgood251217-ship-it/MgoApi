const db = require('../config/db');

const GlobalProduct = {
    async pricesForProducts(productIds, storeId, connection = db) {
        const ids = [...new Set(productIds.map(Number))];
        if (!ids.length) return [];

        const [[schema]] = await connection.query(`SELECT
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME IN ('global_products', 'global_product_variants')) AS tables_ready,
    (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
      AND ((TABLE_NAME = 'products' AND COLUMN_NAME = 'global_product_id')
        OR (TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'global_variant_id'))) AS columns_ready`);
        if (Number(schema.tables_ready) !== 2 || Number(schema.columns_ready) !== 2) return [];

        const [[failure]] = await connection.query(`SELECT COUNT(*) AS total FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'global_products' AND COLUMN_NAME = 'failed_price'`);
        const failedPrice = Number(failure.total) === 1 ? 'g.failed_price' : '0';
        const marks = ids.map(() => '?').join(',');
        const [rows] = await connection.query(
            `SELECT p.product_id,
      g.maklun_price AS reasonable_price, ${failedPrice} AS failed_price
    FROM products p JOIN global_products g ON g.id = p.global_product_id
    WHERE p.store_id = ? AND p.product_id IN (${marks})`,
            [storeId, ...ids]
        );
        return rows;
    },
};

module.exports = GlobalProduct;