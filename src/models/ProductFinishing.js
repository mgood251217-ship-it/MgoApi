const pool = require('../config/db');

const ProductFinishing = {
    ids(value) {
        if (value == null) return [];
        const ids = typeof value === 'string' ? JSON.parse(value) : value;
        if (!Array.isArray(ids) || ids.some((id) => !/^[1-9][0-9]*$/.test(String(id))))
            throw Error('Daftar finishing produk tidak valid.');
        return [...new Set(ids.map(Number))].sort((a, b) => a - b);
    },

    async allowedIdsByProducts(store, ids) {
        if (!ids.length) return {};
        const allowed = {};
        const [products] = await pool.query(
            'SELECT product_id,finishing_ids FROM products WHERE store_id=? AND product_id IN (?)',
            [store, ids]
        );
        const [rows] = await pool.query(
            'SELECT finishing_id FROM finishings WHERE store_id=?',
            [store]
        );
        const existing = new Set(rows.map((row) => Number(row.finishing_id)));
        for (const product of products)
            allowed[product.product_id] = ProductFinishing.ids(product.finishing_ids).filter(
                (id) => existing.has(id)
            );
        return allowed;
    },

    async finishingsByIds(store, ids) {
        if (!ids.length) return [];
        const [rows] = await pool.query(
            'SELECT * FROM finishings WHERE store_id=? AND finishing_id IN (?) ORDER BY name,finishing_id',
            [store, ids]
        );
        return rows;
    },

    async product(store, id) {
        const [[row]] = await pool.query(
            'SELECT product_id,category_id,finishing_ids FROM products WHERE store_id=? AND product_id=?',
            [store, id]
        );
        return row;
    },

    async getByProduct(store, id) {
        const product = await ProductFinishing.product(store, id);
        if (!product) {
            const e = Error('Produk tidak tersedia pada toko ini.');
            e.business = true;
            throw e;
        }
        return ProductFinishing.finishingsByIds(
            store,
            ProductFinishing.ids(product.finishing_ids)
        );
    },

    async previousIds(store, product, item) {
        if (!item) return [];
        const [[row]] = await pool.query(
            'SELECT finishing FROM order_items WHERE store_id=? AND product_id=? AND order_item_id=?',
            [store, product, item]
        );
        return [
            ...new Set(
                String(row?.finishing || '')
                    .split(',')
                    .map(Number)
                    .filter((id) => id > 0)
            ),
        ];
    },
};

module.exports = ProductFinishing;
