const db = require('../config/db');

const Help = {
    async createHelp(data, connection = db) {
        await connection.query(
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

    async getHelps(user, connection = db) {
        const [rows] = await connection.query(
            { sql: 'SELECT * FROM help_center WHERE user_id=?', dateStrings: true },
            [user]
        );
        return rows;
    },

    async updateHelpStatus(id, status, connection = db) {
        await connection.query('UPDATE help_center SET status=? WHERE id=?', [status, id]);
        return true;
    },
};

module.exports = Help;
