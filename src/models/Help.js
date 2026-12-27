const pool = require('../config/db');

const Help = {
    async createHelp(data) {
        await pool.query(
            'INSERT INTO help_center(user_id,category,subject,detail,status,datetime,picture) VALUES(?,?,?,?,?,?,?)',
            [
                data.user_id,
                data.category,
                data.subject,
                data.detail,
                data.status,
                data.datetime,
                data.picture,
            ]
        );
        return true;
    },

    async getHelps(user) {
        const [rows] = await pool.query(
            { sql: 'SELECT * FROM help_center WHERE user_id=?', dateStrings: true },
            [user]
        );
        return rows;
    },

    async updateHelpStatus(id, status) {
        await pool.query('UPDATE help_center SET status=? WHERE id=?', [status, id]);
        return true;
    },
};

module.exports = Help;
