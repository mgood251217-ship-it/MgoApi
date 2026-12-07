const pool = require('../config/db');

function forConnection(db = pool) {
    async function logLogin(person, address, date, source, administrator = null) {
        await db.query(
            'INSERT INTO login_activity(user_id,store_id,address,date,source,administrator_id) VALUES(?,?,?,?,?,?)',
            [person.user_id, person.store_id, address, date, source, administrator]
        );
    }
    return { logLogin };
}

module.exports = { ...forConnection(), forConnection };
