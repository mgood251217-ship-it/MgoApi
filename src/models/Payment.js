const db = require('../config/db');

const Payment = {
    async createPayment(data, connection = db) {
        const [result] = await connection.query(
            'INSERT INTO payment (order_id, store_id, nominal, payment_method, status, date) VALUES (?, ?, ?, ?, ?, ?)',
            [
                data.order_id,
                data.store_id,
                data.nominal,
                data.payment_method,
                data.status,
                data.date,
            ]
        );
        data.payment_id = result.insertId;
        return true;
    },

    async deletePaymentById(id, connection = db) {
        await connection.query('DELETE FROM payment WHERE payment_id = ?', [Number(id)]);
        return true;
    },

    async deletePaymentByOrderId(id, connection = db) {
        await connection.query('DELETE FROM payment WHERE order_id = ?', [Number(id)]);
        return true;
    },

    async getPaymentById(id, connection = db) {
        const [rows] = await connection.query(
            'SELECT * FROM payment WHERE payment_id = ? LIMIT 1',
            [Number(id)]
        );
        return rows[0] || null;
    },

    async getPaymentByOrderId(id, connection = db) {
        const [rows] = await connection.query(
            'SELECT * FROM payment WHERE order_id = ?',
            [Number(id)]
        );
        return rows;
    },

    async getPaidByOrderId(id, connection = db) {
        const [rows] = await connection.query(
            'SELECT COALESCE(SUM(nominal), 0) AS total_nominal FROM payment WHERE order_id = ?',
            [Number(id)]
        );
        return rows[0] ? rows[0].total_nominal : 0;
    },

    async addTfImage(data, connection = db) {
        await connection.query(
            'INSERT INTO transfers (order_id, store_id, img, date) VALUES (?, ?, ?, ?)',
            [data.order_id, data.store_id, data.img, data.date]
        );
        return true;
    },

    async updateLastStatusPayment(orderId, value, connection = db) {
        await connection.query(
            'UPDATE payment SET status=? WHERE order_id=? ORDER BY date DESC,payment_id DESC LIMIT 1',
            [value, orderId]
        );
        return true;
    },

    async updatePayment(data, connection = db) {
        await connection.query(
            'UPDATE payment SET nominal = ?, payment_method = ?, date = ?, status = ? WHERE payment_id = ?',
            [data.nominal, data.payment_method, data.date, data.status, data.payment_id]
        );
        return true;
    },
};

module.exports = Payment;
