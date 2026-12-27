const db = require('../../config/db');

const Payment = {
    async listing(store, input, connection = db) {
        const params = [
            store,
            input.from,
            input.until,
            '%' + input.search + '%',
            '%' + input.search + '%',
        ];
        const from =
            ' FROM payment p JOIN orders o ON p.order_id=o.order_id WHERE p.store_id=? AND p.date BETWEEN ? AND ? AND (o.customer_name LIKE ? OR o.nomorator LIKE ?)';
        const total = Number(
            (await connection.query('SELECT COUNT(*) AS total' + from, params))[0][0].total
        );
        const [rows] = await connection.query(
            'SELECT p.*,o.customer_name,o.nomorator' +
                from +
                ' ORDER BY p.date DESC,p.payment_id DESC LIMIT ? OFFSET ?',
            [...params, input.limit, (input.page - 1) * input.limit]
        );
        return { payments: rows, total };
    },

    async find(id, store, connection = db) {
        return (
            await connection.query(
                'SELECT * FROM payment WHERE payment_id=? AND store_id=? FOR UPDATE',
                [id, store]
            )
        )[0][0];
    },

    async order(id, store, connection = db) {
        return (
            await connection.query(
                'SELECT * FROM orders WHERE order_id=? AND store_id=? FOR UPDATE',
                [id, store]
            )
        )[0][0];
    },

    async rows(order, store, connection = db) {
        return (
            await connection.query(
                'SELECT * FROM payment WHERE order_id=? AND store_id=? ORDER BY date,payment_id',
                [order, store]
            )
        )[0];
    },

    async create(data, connection = db) {
        const keys = ['order_id', 'store_id', 'nominal', 'payment_method', 'status', 'date'];
        return (
            await connection.query(
                `INSERT INTO payment(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`,
                keys.map((key) => data[key])
            )
        )[0].insertId;
    },

    async update(id, data, connection = db) {
        await connection.query(
            'UPDATE payment SET nominal=?,payment_method=?,date=? WHERE payment_id=?',
            [data.nominal, data.payment_method, data.date, id]
        );
    },

    async delete(id, connection = db) {
        await connection.query('DELETE FROM payment WHERE payment_id=?', [id]);
    },

    async statuses(order, store, last, connection = db) {
        await connection.query("UPDATE payment SET status='DP' WHERE order_id=? AND store_id=?", [
            order,
            store,
        ]);
        if (last)
            await connection.query(
                "UPDATE payment SET status='LUNAS' WHERE payment_id=? AND store_id=?",
                [last, store]
            );
    },
};

module.exports = Payment;
