const pool = require('../../config/db');
const Schema = require('../Schema');

const schemas = new WeakMap();

const Order = {
    schemaFor() {
        if (!schemas.has(pool)) schemas.set(pool, Schema);
        return schemas.get(pool);
    },

    async listing(store, input) {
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
            (await pool.query('SELECT COUNT(*) AS total FROM orders o' + where, params))[0][0].total
        );
        const [rows] = await pool.query(
            'SELECT o.*,(SELECT COUNT(*) FROM order_items oi WHERE oi.order_id=o.order_id) AS item_count FROM orders o' +
                where +
                ' ORDER BY o.order_id DESC LIMIT ? OFFSET ?',
            [...params, input.limit, (input.page - 1) * input.limit]
        );
        if (!rows.length) return { orders: [], total };
        const ids = rows.map((row) => row.order_id);
        const [payments] = await pool.query(
            "SELECT order_id,SUM(CASE WHEN status='DP' THEN nominal ELSE 0 END) AS total_dp,MAX(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) AS is_lunas,MAX(CASE WHEN status='LUNAS' THEN payment_method ELSE NULL END) AS lunas_method,COALESCE(SUM(nominal),0) AS total_paid FROM payment WHERE order_id IN (?) GROUP BY order_id",
            [ids]
        );
        const [projects] = await pool.query(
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
                  await pool.query('SELECT user_id,initial FROM users WHERE user_id IN (?)', [
                      userIds,
                  ])
              )[0]
            : [];
        return { orders: rows, total, payments, projects, users };
    },

    async archiveItems(order, store, db = pool) {
        const schema = Order.schemaFor();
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
        await db.query(
            `INSERT INTO deleted_order_items(${fields.join(',')}) SELECT ${fields.join(',')} FROM order_items WHERE order_id=? AND store_id=?`,
            [order, store]
        );
    },

    async clearDependencies(order, db = pool) {
        for (const table of ['payment', 'projects', 'note_orders', 'diskon_order_items'])
            await db.query(`DELETE FROM ${table} WHERE order_id=?`, [order]);
    },

    async paymentDates(order, store, db = pool) {
        const [rows] = await db.query(
            'SELECT DISTINCT DATE(date) AS date FROM payment WHERE order_id=? AND store_id=?',
            [order, store]
        );
        return rows.map((row) => row.date).filter(Boolean);
    },

    async clearItems(order, store) {
        await pool.query('DELETE FROM diskon_order_items WHERE order_id=?', [order]);
        await pool.query('DELETE FROM order_items WHERE order_id=? AND store_id=?', [order, store]);
        await pool.query('UPDATE orders SET total=0 WHERE order_id=? AND store_id=?', [
            order,
            store,
        ]);
    },

    async items(order, store) {
        return (
            await pool.query(
                'SELECT * FROM order_items WHERE order_id=? AND store_id=? FOR UPDATE',
                [order, store]
            )
        )[0];
    },

    async restoreFinishing(id, store, quantity) {
        await pool.query(
            'UPDATE finishings SET stock=stock+? WHERE finishing_id=? AND store_id=?',
            [quantity, id, store]
        );
    },
};

module.exports = Order;
