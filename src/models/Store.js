const pool = require('../config/db');

const Store = {
    async getStoreById(id) {
        const [rows] = await pool.query('SELECT * FROM stores WHERE store_id = ? LIMIT 1', [id]);
        return rows[0] || null;
    },

    async getStoreForMaklun(id) {
        const [rows] = await pool.query(
            'SELECT store_id, name FROM stores WHERE NOT store_id = ? ORDER BY name',
            [id]
        );
        return rows;
    },

    async getMachineByStoreId(id) {
        const [rows] = await pool.query(
            'SELECT machine_id, name, type FROM machine WHERE store_id = ? ORDER BY type ASC, name ASC',
            [id]
        );
        return rows;
    },

    async createMachine(data) {
        const [result] = await pool.query(
            'INSERT INTO machine (store_id, name, type) VALUES (?, ?, ?)',
            [data.store_id, data.name, data.type]
        );
        return result.affectedRows > 0;
    },

    async updateMachine(data) {
        const [result] = await pool.query(
            'UPDATE machine SET name = ?, type = ? WHERE machine_id = ? AND store_id = ?',
            [data.name, data.type, data.machine_id, data.store_id]
        );
        return result.affectedRows > 0;
    },

    async machineHasTroubles(id, storeId) {
        const [[row]] = await pool.query(
            'SELECT 1 AS found FROM machine_troubles WHERE machine_id=? AND store_id=? LIMIT 1',
            [id, storeId]
        );
        return Boolean(row);
    },

    async deleteMachine(id, storeId) {
        await pool.query('DELETE FROM machine WHERE machine_id = ? AND store_id = ?', [
            id,
            storeId,
        ]);
        return true;
    },
};

module.exports = Store;
