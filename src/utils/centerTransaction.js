const pool = require('../config/db');

module.exports = async function transaction(work, readOnly = false) {
    const connection = await pool.getConnection();
    try {
        if (readOnly) {
            await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await connection.query('SET TRANSACTION READ ONLY');
        }
        await connection.beginTransaction();
        const db = { query: (sql, values) => connection.query({ sql, dateStrings: true }, values) };
        const result = await work(db);
        await connection.commit();
        return result;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};
