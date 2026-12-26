const db = require('../config/db');

const FailureReason = {
    async getAll(connection = db) {
        const [rows] = await connection.query(
            "SELECT failure_reason_id,type,name FROM failure_reasons WHERE type IN ('design','print','finishing') ORDER BY type,name"
        );
        return rows.map((row) => ({
            ...row,
            failure_reason_id: String(row.failure_reason_id),
        }));
    },

    async getByIds(ids, connection = db) {
        if (!ids.length) return [];
        const [rows] = await connection.query(
            'SELECT failure_reason_id,type,name FROM failure_reasons WHERE failure_reason_id IN (?)',
            [ids]
        );
        return rows;
    },

    async findOrCreate(type, name, connection = db) {
        const [result] = await connection.query(
            'INSERT INTO failure_reasons(type,name) VALUES(?,?) ON DUPLICATE KEY UPDATE failure_reason_id=LAST_INSERT_ID(failure_reason_id)',
            [type, name]
        );
        return result.insertId;
    },
};

module.exports = FailureReason;