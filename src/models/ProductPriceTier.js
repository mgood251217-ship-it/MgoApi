const db = require('../config/db');
const Schema = require('./Schema');
const ProductFinishingPrice = require('./ProductFinishingPrice');
const ProductVariant = require('./ProductVariant');

const schemas = new WeakMap();

const ProductPriceTier = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async rules(
        store,
        product,
        variant = 0,
        connection = db,
        schema = ProductPriceTier.schemaFor(connection)
    ) {
        if (!(await ProductPriceTier.isAvailable(connection, schema))) return [];
        if (variant)
            return (await ProductPriceTier.rulesForVariants(store, product, connection, schema))
                .filter((row) => Number(row.product_variant_id) === Number(variant))
                .map(({ product_variant_id, ...row }) => row);
        const rows = await ProductPriceTier.rulesForProducts(store, [product], connection, schema);
        return rows.map(({ product_id, ...row }) => row);
    },

    async getItems(
        store,
        order,
        product = 0,
        connection = db,
        schema = ProductPriceTier.schemaFor(connection)
    ) {
        if (!(await ProductPriceTier.isAvailable(connection, schema))) return [];
        const [rows] = await connection.query(
            'SELECT * FROM order_items WHERE store_id=? AND order_id=? AND (?=0 OR product_id=?) AND tier_price_data IS NOT NULL ORDER BY order_item_id',
            [store, order, product, product]
        );
        return rows;
    },

    async getProduct(store, id, connection = db) {
        const [[row]] = await connection.query(
            'SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON c.category_id=p.category_id WHERE p.product_id=? AND p.store_id=?',
            [id, store]
        );
        return row || null;
    },

    async getFinishing(store, id, connection = db) {
        const [[row]] = await connection.query(
            'SELECT * FROM finishings WHERE finishing_id=? AND store_id=?',
            [id, store]
        );
        return row || null;
    },

    async saveItem(
        store,
        order,
        id,
        item,
        update,
        connection = db,
        schema = ProductPriceTier.schemaFor(connection)
    ) {
        const fields = [
            'product_id',
            'judul',
            'size',
            'quantity',
            'unit',
            'amount',
            'finishing',
            'tier_price_data',
        ];
        const values = [
            item.product_id,
            item.judul,
            item.size,
            item.quantity,
            item.unit,
            item.amount,
            item.finishing_str,
            item.tier_price_data ?? null,
        ];
        if (await ProductVariant.isAvailable(connection, schema)) {
            fields.push('product_variant_id', 'product_variant_data');
            values.push(item.product_variant_id ?? null, item.product_variant_data ?? null);
        }
        if (await ProductFinishingPrice.table(connection, schema)) {
            fields.push('product_finishing_price_id');
            values.push(item.product_finishing_price_id ?? null);
        }
        if (await schema.has('order_items', 'laser_product_id')) {
            fields.push('laser_product_id');
            values.push(item.laser_product_id ?? null);
        }
        if (update)
            await connection.query(
                `UPDATE order_items SET ${fields.map((field) => field + '=?').join(',')} WHERE order_item_id=? AND store_id=?`,
                [...values, id, store]
            );
        else
            await connection.query(
                `INSERT INTO order_items (${fields.join(',')},store_id,order_id) VALUES (${fields.map(() => '?').join(',')},?,?)`,
                [...values, store, order]
            );
    },

    async isAvailable(connection = db, schema = ProductPriceTier.schemaFor(connection)) {
        return (
            (await schema.has('product_price_tiers')) &&
            (await schema.has('order_items', 'tier_price_data'))
        );
    },

    async rulesForProducts(
        store,
        ids,
        connection = db,
        schema = ProductPriceTier.schemaFor(connection)
    ) {
        if (!ids.length || !(await ProductPriceTier.isAvailable(connection, schema))) return [];
        const [rows] = await connection.query(
            'SELECT product_id,quantity_above,price FROM product_price_tiers WHERE store_id=? AND product_id IN (?) ORDER BY product_id,quantity_above',
            [store, ids]
        );
        return rows;
    },

    async rulesForVariants(
        store,
        product,
        connection = db,
        schema = ProductPriceTier.schemaFor(connection)
    ) {
        if (
            !(await ProductPriceTier.isAvailable(connection, schema)) ||
            !(await schema.has('product_variant_price_tiers')) ||
            !(await ProductVariant.isAvailable(connection, schema))
        )
            return [];
        const [rows] = await connection.query(
            'SELECT product_variant_id,quantity_above,price FROM product_variant_price_tiers WHERE store_id=? AND product_id=? ORDER BY product_variant_id,quantity_above',
            [store, product]
        );
        return rows;
    },
};

module.exports = ProductPriceTier;