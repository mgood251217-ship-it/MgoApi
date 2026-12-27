const crypto = require('crypto');
const db = require('../../config/db');
const { hash } = require('../Auth');

const DesktopLoginTicket = {
    async issue(administrator, store, user, type, connection = db) {
        const ticket = crypto.randomBytes(32).toString('hex'),
            now = Math.floor(Date.now() / 1000);
        await connection.query('DELETE FROM desktop_login_tickets WHERE expires_at<=?', [now]);
        await connection.query(
            'INSERT INTO desktop_login_tickets(id,administrator_id,store_id,user_id,type,expires_at) VALUES(?,?,?,?,?,?)',
            [hash(ticket), administrator, store, user, type, now + 120]
        );
        return ticket;
    },
};

module.exports = DesktopLoginTicket;
