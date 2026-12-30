const pool = require('../config/db');
const Schema = require('./Schema');
const ProductFinishingPrice = require('./ProductFinishingPrice');
const ProductVariant = require('./ProductVariant');

const schemas = new WeakMap();

const ProductPriceTier = {
    schemaFor() {
        if (!schemas.has(pool)) schemas.set(pool, Schema);
        return schemas.get(pool);
    },

    async rules(store, product, variant = 0, schema = ProductPriceTier.schemaFor()) {
        if (!(await ProductPriceTier.isAvailable(schema))) return [];
        if (variant)
            return (await ProductPriceTier.rulesForVariants(store, product, schema))
                .filter((row) => Number(row.product_variant_id) === Number(variant))
                .map(({ product_variant_id, ...row }) => row);
        const rows = await ProductPriceTier.rulesForProducts(store, [product], schema);
        return rows.map(({ product_id, ...row }) => row);
    },

    async getItems(store, order, product = 0, schema = ProductPriceTier.schemaFor(), db = pool) {
        if (!(await ProductPriceTier.isAvailable(schema))) return [];
        const [rows] = await db.query(
            'SELECT * FROM order_items WHERE store_id=? AND order_id=? AND (?=0 OR product_id=?) AND tier_price_data IS NOT NULL ORDER BY order_item_id',
            [store, order, product, product]
        );
        return rows;
    },

    async getProduct(store, id) {
        const [[row]] = await pool.query(
            'SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON c.category_id=p.category_id WHERE p.product_id=? AND p.store_id=?',
            [id, store]
        );
        return row || null;
    },

    async getFinishing(store, id) {
        const [[row]] = await pool.query(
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
        schema = ProductPriceTier.schemaFor(),
        db = pool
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
        if (await ProductVariant.isAvailable(schema)) {
            fields.push('product_variant_id', 'product_variant_data');
            values.push(item.product_variant_id ?? null, item.product_variant_data ?? null);
        }
        if (await ProductFinishingPrice.table(schema)) {
            fields.push('product_finishing_price_id');
            values.push(item.product_finishing_price_id ?? null);
        }
        if (await schema.has('order_items', 'laser_product_id')) {
            fields.push('laser_product_id');
            values.push(item.laser_product_id ?? null);
        }
        if (update)
            await db.query(
                `UPDATE order_items SET ${fields.map((field) => field + '=?').join(',')} WHERE order_item_id=? AND store_id=?`,
                [...values, id, store]
            );
        else {
            if (await schema.has('order_items', 'maklun')) {
                fields.push('maklun');
                values.push(0);
            }
            await db.query(
                `INSERT INTO order_items (${fields.join(',')},store_id,order_id) VALUES (${fields.map(() => '?').join(',')},?,?)`,
                [...values, store, order]
            );
        }
    },

    async isAvailable(schema = ProductPriceTier.schemaFor()) {
        return (
            (await schema.has('product_price_tiers')) &&
            (await schema.has('order_items', 'tier_price_data'))
        );
    },

    async rulesForProducts(store, ids, schema = ProductPriceTier.schemaFor()) {
        if (!ids.length || !(await ProductPriceTier.isAvailable(schema))) return [];
        const [rows] = await pool.query(
            'SELECT product_id,quantity_above,price FROM product_price_tiers WHERE store_id=? AND product_id IN (?) ORDER BY product_id,quantity_above',
            [store, ids]
        );
        return rows;
    },

    async rulesForVariants(store, product, schema = ProductPriceTier.schemaFor()) {
        if (
            !(await ProductPriceTier.isAvailable(schema)) ||
            !(await schema.has('product_variant_price_tiers')) ||
            !(await ProductVariant.isAvailable(schema))
        )
            return [];
        const [rows] = await pool.query(
            'SELECT product_variant_id,quantity_above,price FROM product_variant_price_tiers WHERE store_id=? AND product_id=? ORDER BY product_variant_id,quantity_above',
            [store, product]
        );
        return rows;
    },
};

module.exports = ProductPriceTier;
