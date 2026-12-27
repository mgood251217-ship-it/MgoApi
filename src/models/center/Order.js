const db = require('../../config/db');
const Schema = require('../Schema');

const schemas = new WeakMap();

const Order = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async listing(store, input, connection = db) {
        const params = [
            store,
            input.from,
            input.until,
            '%' + input.search + '%',
            '%' + input.search + '%',
        ];
        const where =
            ' WHERE o.store_id=? AND o.date BETWEEN ? AND ? AND (o.customer_name LIKE ? OR o.nomorator LIKE ?)';
        const total = Number(
            (await connection.query('SELECT COUNT(*) AS total FROM orders o' + where, params))[0][0]
                .total
        );
        const [rows] = await connection.query(
            'SELECT o.*,(SELECT COUNT(*) FROM order_items oi WHERE oi.order_id=o.order_id) AS item_count FROM orders o' +
                where +
                ' ORDER BY o.order_id DESC LIMIT ? OFFSET ?',
            [...params, input.limit, (input.page - 1) * input.limit]
        );
        if (!rows.length) return { orders: [], total };
        const ids = rows.map((row) => row.order_id);
        const [payments] = await connection.query(
            "SELECT order_id,SUM(CASE WHEN status='DP' THEN nominal ELSE 0 END) AS total_dp,MAX(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) AS is_lunas,MAX(CASE WHEN status='LUNAS' THEN payment_method ELSE NULL END) AS lunas_method,COALESCE(SUM(nominal),0) AS total_paid FROM payment WHERE order_id IN (?) GROUP BY order_id",
            [ids]
        );
        const [projects] = await connection.query(
            'SELECT p1.order_id,p1.status,p1.process,p1.user_id FROM projects p1 JOIN (SELECT order_id,MAX(date) AS latest FROM projects WHERE order_id IN (?) GROUP BY order_id) p2 ON p1.order_id=p2.order_id AND p1.date=p2.latest',
            [ids]
        );
        const userIds = [
            ...new Set(
                [...rows.map((row) => row.user_id), ...projects.map((row) => row.user_id)].filter(
                    Boolean
                )
            ),
        ];
        const users = userIds.length
            ? (
                  await connection.query('SELECT user_id,initial FROM users WHERE user_id IN (?)', [
                      userIds,
                  ])
              )[0]
            : [];
        return { orders: rows, total, payments, projects, users };
    },

    async archiveItems(order, store, connection = db) {
        const schema = Order.schemaFor(connection);
        const fields = [
            'order_item_id',
            'store_id',
            'order_id',
            'product_id',
            'judul',
            'finishing',
            'size',
            'quantity',
            'unit',
            'amount',
        ];
        for (const field of [
            'maklun',
            'product_variant_id',
            'product_variant_data',
            'tier_price_data',
            'product_finishing_price_id',
            'laser_product_id',
        ])
            if (await schema.has('order_items', field)) fields.push(field);
        if (!(await schema.has('deleted_order_items', ...fields)))
            throw Error('Skema arsip item belum lengkap. Jalankan archive_order_item_details.sql.');
        await connection.query(
            `INSERT INTO deleted_order_items(${fields.join(',')}) SELECT ${fields.join(',')} FROM order_items WHERE order_id=? AND store_id=?`,
            [order, store]
        );
    },

    async clearDependencies(order, connection = db) {
        for (const table of ['payment', 'projects', 'note_orders', 'diskon_order_items'])
            await connection.query(`DELETE FROM ${table} WHERE order_id=?`, [order]);
    },

    async paymentDates(order, store, connection = db) {
        const [rows] = await connection.query(
            'SELECT DISTINCT DATE(date) AS date FROM payment WHERE order_id=? AND store_id=?',
            [order, store]
        );
        return rows.map((row) => row.date).filter(Boolean);
    },

    async clearItems(order, store, connection = db) {
        await connection.query('DELETE FROM diskon_order_items WHERE order_id=?', [order]);
        await connection.query('DELETE FROM order_items WHERE order_id=? AND store_id=?', [
            order,
            store,
        ]);
        await connection.query('UPDATE orders SET total=0 WHERE order_id=? AND store_id=?', [
            order,
            store,
        ]);
    },

    async items(order, store, connection = db) {
        return (
            await connection.query(
                'SELECT * FROM order_items WHERE order_id=? AND store_id=? FOR UPDATE',
                [order, store]
            )
        )[0];
    },

    async restoreFinishing(id, store, quantity, connection = db) {
        await connection.query(
            'UPDATE finishings SET stock=stock+? WHERE finishing_id=? AND store_id=?',
            [quantity, id, store]
        );
    },
};

module.exports = Order;
