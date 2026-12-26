const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const ProductVariant = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async isAvailable(connection = db, schema = ProductVariant.schemaFor(connection)) {
        return (
            (await schema.has('product_variants')) &&
            (await schema.has('product_variant_components')) &&
            (await schema.has('order_items', 'product_variant_id', 'product_variant_data'))
        );
    },

    async getByProducts(
        store,
        ids,
        connection = db,
        schema = ProductVariant.schemaFor(connection)
    ) {
        if (!ids.length || !(await ProductVariant.isAvailable(connection, schema))) return [];
        const [rows] = await connection.query(
            `SELECT v.* FROM product_variants v JOIN products p ON p.product_id=v.product_id AND p.store_id=?
      WHERE v.store_id=? AND v.product_id IN (?) ORDER BY v.id`,
            [store, store, ids]
        );
        return rows;
    },

    async getComponentsByProducts(store, ids, masters, connection = db) {
        const fields = masters
            ? 'c.id AS recipe_id,c.variant_id,c.component_id,COALESCE(m.name,c.name) AS name,c.quantity'
            : 'c.id AS recipe_id,c.variant_id,c.name,c.quantity';
        const [rows] = await connection.query(
            `SELECT ${fields} FROM product_variant_components c JOIN product_variants v ON v.id=c.variant_id
      ${masters ? 'LEFT JOIN production_components m ON m.id=c.component_id AND m.store_id=?' : ''}
      WHERE v.store_id=? AND v.product_id IN (?) ORDER BY c.id`,
            masters ? [store, store, ids] : [store, ids]
        );
        return rows;
    },

    productionSnapshotFilter() {
        return "oi.product_variant_data IS NOT NULL AND COALESCE(oi.product_variant_id, JSON_EXTRACT(IF(JSON_VALID(oi.product_variant_data), oi.product_variant_data, '{}'), '$.id'), 0) > 0";
    },

    orderFields() {
        return 'variant_master.options_json AS variant_options_json,variant_master.price AS variant_master_price,variant_product.name AS variant_product_name,variant_product.unit_type AS variant_unit_type,variant_category.name AS variant_category_name';
    },

    orderJoins(alias = 'oi') {
        return `LEFT JOIN product_variants variant_master ON variant_master.id=${alias}.product_variant_id AND variant_master.product_id=${alias}.product_id AND variant_master.store_id=${alias}.store_id LEFT JOIN products variant_product ON variant_product.product_id=${alias}.product_id AND variant_product.store_id=${alias}.store_id LEFT JOIN categories variant_category ON variant_category.category_id=variant_product.category_id AND variant_category.store_id=${alias}.store_id`;
    },

    async getProductionRows(store, start, end, withUnitType, connection = db) {
        const fields = withUnitType ? ',p.unit_type AS current_unit_type' : '',
            join = withUnitType
                ? 'LEFT JOIN products p ON p.product_id=oi.product_id AND p.store_id=oi.store_id'
                : '';
        const [rows] = await connection.query(
            `SELECT oi.product_id,oi.product_variant_id,oi.quantity,oi.product_variant_data,${ProductVariant.orderFields()}${fields} FROM order_items oi JOIN orders o ON o.order_id=oi.order_id AND o.store_id=oi.store_id ${join} ${ProductVariant.orderJoins()} WHERE oi.store_id=? AND o.date BETWEEN ? AND ? AND ${ProductVariant.productionSnapshotFilter()}`,
            [store, start, end]
        );
        return rows;
    },
};

module.exports = ProductVariant;
