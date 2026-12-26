const db = require('../config/db');
const BusinessError = require('../utils/BusinessError');
const Schema = require('./Schema');

const schemas = new WeakMap();

const OrderDiscount = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async productMatch(connection = db, schema = OrderDiscount.schemaFor(connection)) {
        return (await schema.has('order_items', 'tier_price_data'))
            ? "(oi.product_id=d.product_id OR JSON_CONTAINS(oi.tier_price_data,CAST(d.product_id AS CHAR),'$.migration_product_ids')=1)"
            : 'oi.product_id=d.product_id';
    },

    async getByOrder(order, store, connection = db, schema = OrderDiscount.schemaFor(connection)) {
        const [rows] = await connection.query(
            `SELECT d.product_id,d.diskon AS discount,COALESCE(p.name,CONCAT('Produk #',d.product_id)) AS product_name,
      NOT EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=d.order_id AND ${await OrderDiscount.productMatch(connection, schema)}) AS can_delete
      FROM diskon_order_items d JOIN orders o ON o.order_id=d.order_id AND o.store_id=? LEFT JOIN products p ON p.product_id=d.product_id AND p.store_id=o.store_id WHERE d.order_id=? AND d.diskon>0 ORDER BY product_name,d.product_id`,
            [store, order]
        );
        return rows;
    },

    async delete(
        order,
        product,
        store,
        connection = db,
        schema = OrderDiscount.schemaFor(connection)
    ) {
        if (order <= 0 || product <= 0 || store <= 0)
            throw new BusinessError('Order dan produk tidak valid.');
        const [[row]] = await connection.query(
            'SELECT order_id FROM orders WHERE order_id=? AND store_id=? FOR UPDATE',
            [order, store]
        );
        if (!row) throw new BusinessError('Order tidak ditemukan pada toko ini.');
        const match = await OrderDiscount.productMatch(connection, schema);
        const [[used]] = await connection.query(
            `SELECT d.product_id FROM diskon_order_items d WHERE d.order_id=? AND d.product_id=? AND EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=d.order_id AND ${match}) FOR UPDATE`,
            [order, product]
        );
        if (used)
            throw new BusinessError(
                'Hapus semua item produk ini dari order terlebih dahulu sebelum menghapus diskonnya.'
            );
        const [result] = await connection.query(
            `DELETE d FROM diskon_order_items d WHERE d.order_id=? AND d.product_id=? AND NOT EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=d.order_id AND ${match})`,
            [order, product]
        );
        if (!result.affectedRows)
            throw new BusinessError(
                'Diskon tidak ditemukan atau produk masih ada di order ini. Muat ulang daftar item.'
            );
    },
};

module.exports = OrderDiscount;
