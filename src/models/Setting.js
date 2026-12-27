const pool = require('../config/db');

// bind_param('i') PHP mengubah nilai menjadi bilangan bulat sebelum query.
function integer(value) {
    if (value === true) return 1;
    if (Array.isArray(value)) return value.length ? 1 : 0;
    if (value && typeof value === 'object') return 1;
    const number = parseFloat(value);
    return Number.isFinite(number) ? Math.trunc(number) : 0;
}

const Setting = {
    async create(data) {
        await pool.query(
            'INSERT INTO user_setting (user_id, mode, preview_print, customer_limit) VALUES (?, ?, ?, ?)',
            [
                data.user_id,
                data.mode == null ? null : integer(data.mode),
                data.preview_print == null ? null : integer(data.preview_print),
                data.customer_limit == null ? null : integer(data.customer_limit),
            ]
        );
        return true;
    },

    async updateOneValue(id, column, value) {
        const allowedColumns = ['mode', 'preview_print', 'customer_limit'];

        if (!allowedColumns.includes(column)) return '';

        await pool.query(`UPDATE user_setting SET \`${column}\` = ? WHERE user_id = ?`, [
            integer(value),
            id,
        ]);
        return true;
    },

    async getUserSettingByUserId(id) {
        const [rows] = await pool.query('SELECT * FROM user_setting WHERE user_id = ?', [id]);
        return rows[0] || [];
    },

    async cekUserSetting(id) {
        const [rows] = await pool.query('SELECT 1 FROM user_setting WHERE user_id = ?', [id]);
        return rows.length > 0;
    },

    async getOneValue(id, column) {
        const allowedColumns = ['mode', 'preview_print', 'customer_limit'];

        if (!allowedColumns.includes(column)) return '';

        const [rows] = await pool.query(
            `SELECT \`${column}\` FROM user_setting WHERE user_id = ?`,
            [id]
        );
        return rows[0] ? rows[0][column] : '';
    },
};

module.exports = Setting;
