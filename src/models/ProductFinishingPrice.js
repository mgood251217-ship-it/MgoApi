const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const ProductFinishingPrice = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async table(connection = db, schema = ProductFinishingPrice.schemaFor(connection)) {
        if (!(await schema.has('order_items', 'product_finishing_price_id'))) return null;
        for (const name of ['product_package', 'product_finishing_prices'])
            if (
                await schema.has(
                    name,
                    'id',
                    'store_id',
                    'product_id',
                    'finishing_id',
                    'panjang',
                    'lebar',
                    'price'
                )
            )
                return name;
        return null;
    },

    async countsForProducts(
        store,
        ids,
        connection = db,
        schema = ProductFinishingPrice.schemaFor(connection)
    ) {
        const table = await ProductFinishingPrice.table(connection, schema);
        return table ? schema.counts(table, store, ids) : {};
    },

    async getByStore(
        store,
        category = 0,
        connection = db,
        schema = ProductFinishingPrice.schemaFor(connection)
    ) {
        const table = await ProductFinishingPrice.table(connection, schema);
        if (!table) return [];
        const [rows] = await connection.query(
            `SELECT r.*,p.name AS product_name,p.category_id,c.name AS category,f.name AS finishing_name,
      f.unit_type AS finishing_unit_type,(f.track_stock=1) AS finishing_track_stock,
      (c.name IN ('INDOOR','OUTDOOR') AND p.unit_type='M') AS uses_area,
      ((c.name IN ('INDOOR','OUTDOOR') AND p.unit_type='M') OR (c.name='LASER A3' AND r.panjang>0 AND r.lebar>0)) AS requires_size,
      (p.product_id IS NOT NULL AND c.category_id IS NOT NULL AND f.finishing_id IS NOT NULL AND (
        (c.name IN ('INDOOR','OUTDOOR') AND p.unit_type='M' AND r.panjang>0 AND r.lebar>0)
        OR (c.name='LASER' AND p.unit_type='PCS' AND r.panjang=0 AND r.lebar=0)
        OR (c.name='LASER A3' AND p.unit_type='PCS' AND ((r.panjang=0 AND r.lebar=0) OR (r.panjang>0 AND r.lebar>0))))) AS valid
      FROM ${table} r LEFT JOIN products p ON p.product_id=r.product_id AND p.store_id=?
      LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=? LEFT JOIN finishings f ON f.finishing_id=r.finishing_id AND f.store_id=?
      WHERE r.store_id=? AND (?=0 OR p.category_id=?) ORDER BY c.name,p.name,r.panjang,r.lebar`,
            [store, store, store, store, category, category]
        );
        return rows;
    },
};

module.exports = ProductFinishingPrice;