const defaultPool = require('../config/db');

const isolationLevels = new Set([
    'READ UNCOMMITTED',
    'READ COMMITTED',
    'REPEATABLE READ',
    'SERIALIZABLE',
]);

module.exports = async function transaction(work, options = {}) {
    if (typeof options === 'boolean') options = { readOnly: options };
    const pool = options.pool || defaultPool,
        readOnly = options.readOnly === true,
        isolationLevel = options.isolationLevel || (readOnly ? 'REPEATABLE READ' : null);
    if (isolationLevel && !isolationLevels.has(isolationLevel))
        throw new TypeError('Isolation level tidak didukung.');

    const connection = await pool.getConnection();
    let active = false,
        destroyed = false;
    try {
        if (isolationLevel)
            await connection.query(`SET TRANSACTION ISOLATION LEVEL ${isolationLevel}`);
        if (readOnly) await connection.query('SET TRANSACTION READ ONLY');
        await connection.beginTransaction();
        active = true;
        const result = await work(connection);
        await connection.commit();
        active = false;
        return result;
    } catch (error) {
        if (active)
            try {
                await connection.rollback();
            } catch {
                connection.destroy();
                destroyed = true;
            }
        throw error;
    } finally {
        if (!destroyed) connection.release();
    }
};
