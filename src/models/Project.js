const pool = require('../config/db');

const Project = {
    async createProject(data, db = pool) {
        const [result] = await db.query(
            "INSERT INTO projects (order_id, date, status, process, user_id) VALUES (?, ?, 'BELUM BAYAR', 'BELUM BAYAR', 0)",
            [data.order_id, data.date]
        );
        return result.affectedRows > 0;
    },

    async updateProject(data, db = pool) {
        const [result] = await db.query(
            'UPDATE projects SET status = ?, process = ?, date = ?, user_id = ? WHERE order_id = ?',
            [data.status, data.process, data.date, data.user_id, data.order_id]
        );
        return result.affectedRows > 0;
    },

    async deleteProjectByOrderId(id) {
        const [result] = await pool.query('DELETE FROM projects WHERE order_id = ?', [id]);
        return result.affectedRows > 0;
    },

    async getLastProjectProcessByOrderId(id, db = pool) {
        const [rows] = await db.query(
            'SELECT process FROM projects WHERE order_id = ? ORDER BY date DESC LIMIT 1',
            [id]
        );
        return rows[0] ? rows[0].process : '';
    },

    async getLastProjectStatusByOrderId(id, db = pool) {
        const [rows] = await db.query(
            'SELECT `status` FROM projects WHERE order_id = ? ORDER BY date DESC LIMIT 1',
            [id]
        );
        return rows[0] ? rows[0].status : '';
    },
};

module.exports = Project;
