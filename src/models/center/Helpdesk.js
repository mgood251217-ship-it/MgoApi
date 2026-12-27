const db = require('../../config/db');

const Helpdesk = {
    async tickets(connection = db) {
        return (
            await connection.query(
                'SELECT hc.id,hc.user_id,hc.category,hc.subject,hc.detail,hc.answer,hc.status,hc.datetime,hc.picture,u.name AS user_name,u.username,u.initial,s.name AS store_name FROM help_center hc LEFT JOIN users u ON u.user_id=hc.user_id LEFT JOIN stores s ON s.store_id=u.store_id ORDER BY hc.datetime DESC,hc.id DESC'
            )
        )[0];
    },

    async lock(id, connection = db) {
        return (
            await connection.query('SELECT id FROM help_center WHERE id=? FOR UPDATE', [id])
        )[0][0];
    },

    async answer(id, answer, connection = db) {
        await connection.query('UPDATE help_center SET answer=? WHERE id=?', [answer, id]);
    },

    async status(id, status, connection = db) {
        await connection.query('UPDATE help_center SET status=? WHERE id=?', [status, id]);
    },
};

module.exports = Helpdesk;
