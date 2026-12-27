const pool = require('../config/db');
const { setTimeout: delay } = require('node:timers/promises');

const conflicts = new Set(['ER_CHECKREAD', 'ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
const isConflict = (error) => conflicts.has(error.code) || [1020, 1205, 1213].includes(error.errno);

// Callback hanya menjalankan SQL; kirim response/cache/realtime setelah commit berhasil.
module.exports = async function retryTransaction(work) {
    for (let attempt = 0; attempt < 3; attempt++) {
        const connection = await pool.getConnection();
        let phase = 'begin',
            retry = false,
            destroyed = false;
        try {
            await connection.beginTransaction();
            phase = 'work';
            const result = await work(connection);
            phase = 'commit';
            await connection.commit();
            return result;
        } catch (error) {
            let rolledBack = false;
            try {
                await connection.rollback();
                rolledBack = true;
            } catch {
                destroyed = true;
                connection.destroy();
            }
            // Jangan ulangi kegagalan commit/koneksi karena hasil commit bisa belum diketahui.
            retry = phase === 'work' && rolledBack && isConflict(error) && attempt < 2;
            if (!retry) throw error;
        } finally {
            if (!destroyed) connection.release();
        }
        await delay(25 * (attempt + 1) + Math.floor(Math.random() * 20));
    }
};
