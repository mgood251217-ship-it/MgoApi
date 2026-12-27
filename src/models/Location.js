const pool = require('../config/db');

const Location = {
    async checkLocation(id) {
        const [rows] = await pool.query('SELECT 1 FROM locations WHERE store_id = ?', [id]);
        return rows.length > 0;
    },

    async getAllLocation() {
        const [rows] = await pool.query({
            sql: 'SELECT l.*, s.name FROM locations l JOIN stores s ON l.store_id = s.store_id',
            dateStrings: true,
        });
        // Query teks PHP mengembalikan ID/angka sebagai string.
        return rows.map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([key, value]) => [
                    key,
                    value == null ? null : String(value),
                ])
            )
        );
    },

    async createLocation(data) {
        await pool.query('INSERT INTO locations (store_id, latitude, longitude) VALUES (?, ?, ?)', [
            data.store_id,
            data.latitude,
            data.longitude,
        ]);
        return true;
    },

    async updateLocation(data) {
        await pool.query('UPDATE locations SET latitude = ?, longitude = ? WHERE store_id = ?', [
            data.latitude,
            data.longitude,
            data.store_id,
        ]);
        return true;
    },

    async deleteLocation(id) {
        await pool.query('DELETE FROM locations WHERE store_id = ?', [id]);
        return true;
    },
};

module.exports = Location;
