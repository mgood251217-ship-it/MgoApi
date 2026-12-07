const crypto = require('crypto');
const { hash } = require('../Auth');

async function issue(db, administrator, store, user, type) {
    const ticket = crypto.randomBytes(32).toString('hex'),
        now = Math.floor(Date.now() / 1000);
    await db.query('DELETE FROM desktop_login_tickets WHERE expires_at<=?', [now]);
    await db.query(
        'INSERT INTO desktop_login_tickets(id,administrator_id,store_id,user_id,type,expires_at) VALUES(?,?,?,?,?,?)',
        [hash(ticket), administrator, store, user, type, now + 120]
    );
    return ticket;
}
module.exports = { issue };
