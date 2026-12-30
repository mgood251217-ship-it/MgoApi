const pool = require('../config/db');
const countProducts = require('./ProductCatalogCounts');

const ProductLaserConversion = {
    async hasVariants() {
        return true;
    },

    async countsForProducts(store, ids) {
        return countProducts('product_laser_conversion', store, ids);
    },

    async getByStore(store) {
        const [rows] = await pool.query(
            `SELECT r.*,p.name AS product_name,c.name AS category,p.category_id,p.price AS product_price,lp.name AS laser_name,
      (p.product_id IS NOT NULL AND c.category_id IS NOT NULL AND UPPER(TRIM(c.name))='ANEKA CETAK' AND p.unit_type='PCS'
        AND lp.product_id IS NOT NULL AND UPPER(TRIM(lc.name))='LASER A3' AND lp.unit_type='PCS' AND r.product_quantity>0 AND r.print_quantity>0) AS valid
      FROM product_laser_conversion r LEFT JOIN products p ON p.product_id=r.product_id AND p.store_id=?
      LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=? LEFT JOIN products lp ON lp.product_id=r.laser_product_id AND lp.store_id=?
      LEFT JOIN categories lc ON lc.category_id=lp.category_id AND lc.store_id=? WHERE r.store_id=? ORDER BY c.name,p.name,r.id`,
            [store, store, store, store, store]
        );
        return rows;
    },

    async getFinishings(store) {
        const [rows] = await pool.query(
            'SELECT finishing_id,category_id,name FROM finishings WHERE store_id=?',
            [store]
        );
        return rows;
    },

    async hasOrderMaterials() {
        return true;
    },
};

module.exports = ProductLaserConversion;
