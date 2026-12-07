const pool = require('../config/db');

function forConnection(db = pool) {
    async function checkLocation(id) {
        const [rows] = await db.query('SELECT 1 FROM locations WHERE store_id = ?', [id]);
        return rows.length > 0;
    }
    async function getAllLocation() {
        const [rows] = await db.query({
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
    }
    async function createLocation(data) {
        await db.query('INSERT INTO locations (store_id, latitude, longitude) VALUES (?, ?, ?)', [
            data.store_id,
            data.latitude,
            data.longitude,
        ]);
        return true;
    }
    async function updateLocation(data) {
        await db.query('UPDATE locations SET latitude = ?, longitude = ? WHERE store_id = ?', [
            data.latitude,
            data.longitude,
            data.store_id,
        ]);
        return true;
    }
    async function deleteLocation(id) {
        await db.query('DELETE FROM locations WHERE store_id = ?', [id]);
        return true;
    }
    return { checkLocation, getAllLocation, createLocation, updateLocation, deleteLocation };
}

module.exports = { ...forConnection(), forConnection };
