const pool = require('../config/db');
const countProducts = require('./ProductCatalogCounts');

const ProductFinishingPrice = {
    async table() {
        return 'product_package';
    },

    async countsForProducts(store, ids) {
        return countProducts('product_package', store, ids);
    },

    async getByStore(store, category = 0) {
        const [rows] = await pool.query(
            `SELECT r.*,p.name AS product_name,p.category_id,c.name AS category,f.name AS finishing_name,
      f.unit_type AS finishing_unit_type,(f.track_stock=1) AS finishing_track_stock,
      (c.name IN ('INDOOR','OUTDOOR') AND p.unit_type='M') AS uses_area,
      ((c.name IN ('INDOOR','OUTDOOR') AND p.unit_type='M') OR (c.name='LASER A3' AND r.panjang>0 AND r.lebar>0)) AS requires_size,
      (p.product_id IS NOT NULL AND c.category_id IS NOT NULL AND f.finishing_id IS NOT NULL AND (
        (c.name IN ('INDOOR','OUTDOOR') AND p.unit_type='M' AND r.panjang>0 AND r.lebar>0)
        OR (c.name='LASER' AND p.unit_type='PCS' AND r.panjang=0 AND r.lebar=0)
        OR (c.name='LASER A3' AND p.unit_type='PCS' AND ((r.panjang=0 AND r.lebar=0) OR (r.panjang>0 AND r.lebar>0))))) AS valid
      FROM product_package r LEFT JOIN products p ON p.product_id=r.product_id AND p.store_id=?
      LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=? LEFT JOIN finishings f ON f.finishing_id=r.finishing_id AND f.store_id=?
      WHERE r.store_id=? AND (?=0 OR p.category_id=?) ORDER BY c.name,p.name,r.panjang,r.lebar`,
            [store, store, store, store, category, category]
        );
        return rows;
    },
};

module.exports = ProductFinishingPrice;
