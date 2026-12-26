const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const ProductFinishing = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    ids(value) {
        if (value == null) return [];
        const ids = typeof value === 'string' ? JSON.parse(value) : value;
        if (!Array.isArray(ids) || ids.some((id) => !/^[1-9][0-9]*$/.test(String(id))))
            throw Error('Daftar finishing produk tidak valid.');
        return [...new Set(ids.map(Number))].sort((a, b) => a - b);
    },

    async allowedIdsByProducts(
        store,
        ids,
        connection = db,
        schema = ProductFinishing.schemaFor(connection)
    ) {
        if (!ids.length) return {};
        const allowed = {};
        if (await schema.has('products', 'finishing_ids')) {
            const [products] = await connection.query(
                'SELECT product_id,finishing_ids FROM products WHERE store_id=? AND product_id IN (?)',
                [store, ids]
            );
            const [rows] = await connection.query(
                'SELECT finishing_id FROM finishings WHERE store_id=?',
                [store]
            );
            const existing = new Set(rows.map((row) => Number(row.finishing_id)));
            for (const product of products)
                allowed[product.product_id] = ProductFinishing.ids(product.finishing_ids).filter(
                    (id) => existing.has(id)
                );
        } else {
            const [rows] = await connection.query(
                `SELECT p.product_id,f.finishing_id FROM products p JOIN finishings f
        ON f.store_id=? AND f.category_id=p.category_id WHERE p.store_id=? AND p.product_id IN (?)`,
                [store, store, ids]
            );
            for (const row of rows) (allowed[row.product_id] ||= []).push(Number(row.finishing_id));
        }
        return allowed;
    },

    async finishingsByIds(store, ids, connection = db) {
        if (!ids.length) return [];
        const [rows] = await connection.query(
            'SELECT * FROM finishings WHERE store_id=? AND finishing_id IN (?) ORDER BY name,finishing_id',
            [store, ids]
        );
        return rows;
    },

    async product(store, id, connection = db, schema = ProductFinishing.schemaFor(connection)) {
        const field = (await schema.has('products', 'finishing_ids'))
            ? 'finishing_ids'
            : 'NULL AS finishing_ids';
        const [[row]] = await connection.query(
            `SELECT product_id,category_id,${field} FROM products WHERE store_id=? AND product_id=?`,
            [store, id]
        );
        return row;
    },

    async getByProduct(
        store,
        id,
        connection = db,
        schema = ProductFinishing.schemaFor(connection)
    ) {
        const product = await ProductFinishing.product(store, id, connection, schema);
        if (!product) {
            const e = Error('Produk tidak tersedia pada toko ini.');
            e.business = true;
            throw e;
        }
        if (await schema.has('products', 'finishing_ids'))
            return ProductFinishing.finishingsByIds(
                store,
                ProductFinishing.ids(product.finishing_ids),
                connection
            );
        const [rows] = await connection.query(
            'SELECT * FROM finishings WHERE store_id=? AND category_id=? ORDER BY name,finishing_id',
            [store, product.category_id]
        );
        return rows;
    },

    async previousIds(store, product, item, connection = db) {
        if (!item) return [];
        const [[row]] = await connection.query(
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