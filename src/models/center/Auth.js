const crypto = require('crypto');
const pool = require('../../config/db');

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const publicFields = 'administrator_id,username,name,access';

const Auth = {
    hash,

    async credentials(username) {
        const [rows] = await pool.query(
            `SELECT ${publicFields},password FROM administrator WHERE LOWER(username)=?`,
            [username]
        );
        return rows.length === 1 ? rows[0] : null;
    },

    async createSession(sid, person, expires) {
        await pool.query('DELETE FROM mgo_center_sessions WHERE expires_at<=?', [
            Math.floor(Date.now() / 1000),
        ]);
        await pool.query(
            'INSERT INTO mgo_center_sessions(id,administrator_id,password_hash,expires_at) VALUES(?,?,?,?)',
            [hash(sid), person.administrator_id, hash(person.password), expires]
        );
    },

    async current(sid, administrator) {
        const [[row]] = await pool.query(
            'SELECT a.administrator_id,a.username,a.name,a.access,a.password,s.password_hash FROM administrator a JOIN mgo_center_sessions s ON s.administrator_id=a.administrator_id WHERE s.id=? AND s.administrator_id=? AND s.expires_at>?',
            [hash(sid), administrator, Math.floor(Date.now() / 1000)]
        );
        if (!row || hash(row.password) !== row.password_hash) return null;
        delete row.password;
        delete row.password_hash;
        return row;
    },

    async deleteSession(sid) {
        await pool.query('DELETE FROM mgo_center_sessions WHERE id=?', [hash(sid)]);
    },
};

module.exports = Auth;
