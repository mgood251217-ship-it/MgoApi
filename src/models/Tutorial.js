const pool = require('../config/db');

async function getTutorials() {
    const [rows] = await pool.query({
        sql: 'SELECT * FROM tutorials ORDER BY created_at DESC,id DESC',
        dateStrings: true,
    });
    return rows.map((row) =>
        Object.fromEntries(
            Object.entries(row).map(([key, value]) => [key, value == null ? null : String(value)])
        )
    );
}

module.exports = {
    getTutorials,
};
