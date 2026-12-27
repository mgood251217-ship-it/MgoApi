const db = require('../../config/db');
const Product = require('./Product');

const Pricing = {
    ...Product,

    async rulesListing(
        store,
        variant = false,
        connection = db,
        schema = Pricing.schemaFor(connection)
    ) {
        const table = variant ? 'product_variant_price_tiers' : 'product_price_tiers';
        if (!(await schema.has(table))) return [];
        return (
            await connection.query(
                `SELECT r.*,${variant ? 'v.options_json' : '0 AS product_variant_id'},p.name AS product_name,p.unit_type,p.category_id,c.name AS category FROM ${table} r LEFT JOIN products p ON p.product_id=r.product_id AND p.store_id=? LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=? ${variant ? 'LEFT JOIN product_variants v ON v.id=r.product_variant_id AND v.product_id=r.product_id AND v.store_id=?' : ''} WHERE r.store_id=? ORDER BY c.name,p.name,r.product_id,${variant ? 'r.product_variant_id,' : ''}r.quantity_above`,
                variant ? [store, store, store, store] : [store, store, store]
            )
        )[0];
    },

    async replaceTiers(
        store,
        product,
        variant,
        rows,
        connection = db,
        schema = Pricing.schemaFor(connection)
    ) {
        const table = variant ? 'product_variant_price_tiers' : 'product_price_tiers';
        await connection.query(
            `DELETE FROM ${table} WHERE store_id=? AND product_id=?${variant ? ' AND product_variant_id=?' : ''}`,
            [store, product, ...(variant ? [variant] : [])]
        );
        for (const row of rows)
            await Pricing.insert(
                table,
                {
                    store_id: store,
                    product_id: product,
                    ...(variant ? { product_variant_id: variant } : {}),
                    ...row,
                },
                connection,
                schema
            );
    },

    async promotions(store, connection = db, schema = Pricing.schemaFor(connection)) {
        if (!(await schema.has('product_promotions'))) return [];
        return (
            await connection.query(
                'SELECT r.*,p.name AS product_name,p.category_id,p.unit_type,c.name AS category FROM product_promotions r LEFT JOIN products p ON p.product_id=r.product_id AND p.store_id=? LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=? WHERE r.store_id=? ORDER BY c.name,p.name,r.product_id',
                [store, store, store]
            )
        )[0];
    },

    async savePromotion(store, product, buy, free, connection = db) {
        await connection.query(
            'INSERT INTO product_promotions(store_id,product_id,buy_quantity,free_quantity) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE buy_quantity=VALUES(buy_quantity),free_quantity=VALUES(free_quantity)',
            [store, product, buy, free]
        );
    },

    async deletePromotion(store, product, connection = db) {
        await connection.query('DELETE FROM product_promotions WHERE store_id=? AND product_id=?', [
            store,
            product,
        ]);
    },
};

module.exports = Pricing;
