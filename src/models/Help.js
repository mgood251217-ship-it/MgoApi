const pool = require('../config/db');

function forConnection(db = pool) {
    async function createHelp(data) {
        await db.query(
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
    }
    async function getHelps(user) {
        return (
            await db.query(
                {
                    sql: 'SELECT * FROM help_center WHERE user_id=?',
                    dateStrings: true,
                },
                [user]
            )
        )[0];
    }
    async function updateHelpStatus(id, status) {
        await db.query('UPDATE help_center SET status=? WHERE id=?', [status, id]);
        return true;
    }
    return {
        createHelp,
        getHelps,
        updateHelpStatus,
    };
}

module.exports = {
    ...forConnection(),
    forConnection,
};
