const db = require('../../config/db');
const Schema = require('../Schema');

const schemas = new WeakMap();

const ProductHistory = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async listing(
        store,
        search,
        page,
        connection = db,
        schema = ProductHistory.schemaFor(connection)
    ) {
        const ready = await schema.has('product_creation_logs');
        let stores = [],
            rows = [],
            total = 0,
            totalPages = 1;
        if (ready) {
            stores = (
                await connection.query(
                    'SELECT DISTINCT s.store_id,s.name FROM product_creation_logs l JOIN products p ON p.product_id=l.product_id JOIN stores s ON s.store_id=p.store_id ORDER BY s.name,s.store_id'
                )
            )[0];
            const params = [],
                filters = [],
                from =
                    ' FROM product_creation_logs l LEFT JOIN products p ON p.product_id=l.product_id LEFT JOIN administrator a ON a.administrator_id=l.administrator_id LEFT JOIN stores s ON s.store_id=p.store_id LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=p.store_id';
            if (store) {
                filters.push('p.store_id=?');
                params.push(store);
            }
            if (search) {
                filters.push(
                    '(p.name LIKE ? OR a.name LIKE ? OR a.username LIKE ? OR CAST(l.product_id AS CHAR)=?)'
                );
                params.push('%' + search + '%', '%' + search + '%', '%' + search + '%', search);
            }
            const where = filters.length ? ' WHERE ' + filters.join(' AND ') : '';
            total = Number(
                (await connection.query('SELECT COUNT(*) total' + from + where, params))[0][0].total
            );
            totalPages = Math.max(1, Math.ceil(total / 25));
            page = Math.min(page, totalPages);
            rows = (
                await connection.query(
                    'SELECT l.*,p.name AS product_name,p.unit_type,p.price,s.store_id,s.name AS store_name,c.name AS category_name,a.name AS administrator_name,a.username AS administrator_username' +
                        from +
                        where +
                        ' ORDER BY l.id DESC LIMIT 25 OFFSET ?',
                    [...params, (page - 1) * 25]
                )
            )[0];
        }
        return { ready, rows, stores, total, totalPages, store, search, page, limit: 25 };
    },
};

module.exports = ProductHistory;
