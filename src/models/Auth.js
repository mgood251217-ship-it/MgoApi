const pool = require('../config/db');
const crypto = require('crypto');
const Schema = require('./Schema');

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

function forConnection(db = pool) {
    const rows = async (sql, args = []) => (await db.query(sql, args))[0];
    async function user(id) {
        const schema = new Schema(db),
            field = (await schema.has('users', 'production_sections'))
                ? 'production_sections'
                : 'NULL AS production_sections';
        return (
            (
                await rows(
                    `SELECT user_id,username,name,store_id,initial,role,picture,${field} FROM users WHERE user_id=? AND is_deleted=0`,
                    [id]
                )
            )[0] || null
        );
    }
    async function credentials(username) {
        return (
            (
                await rows(
                    'SELECT user_id,password FROM users WHERE LOWER(username)=? AND is_deleted=0',
                    [username]
                )
            )[0] || null
        );
    }
    async function store(id) {
        return (
            (
                await rows('SELECT store_id,name,logo,email,address FROM stores WHERE store_id=?', [
                    id,
                ])
            )[0] || null
        );
    }
    async function createSession(sid, person, expires, administrator = null) {
        await rows('DELETE FROM mgo_auth_sessions WHERE expires_at<=?', [
            Math.floor(Date.now() / 1000),
        ]);
        await rows(
            'INSERT INTO mgo_auth_sessions(id,user_id,store_id,administrator_id,expires_at) VALUES(?,?,?,?,?)',
            [hash(sid), person.user_id, person.store_id, administrator, expires]
        );
    }
    async function deleteSession(sid) {
        if (sid) await rows('DELETE FROM mgo_auth_sessions WHERE id=?', [hash(sid)]);
    }
    async function consumeTicket(ticket) {
        const connection = await pool.getConnection();
        let entry;
        try {
            await connection.beginTransaction();
            const [[row]] = await connection.query(
                'SELECT * FROM desktop_login_tickets WHERE id=? FOR UPDATE',
                [hash(ticket)]
            );
            entry = row;
            await connection.query('DELETE FROM desktop_login_tickets WHERE id=?', [hash(ticket)]);
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
        return entry && Number(entry.expires_at) > Math.floor(Date.now() / 1000) ? entry : null;
    }
    async function ticketUser(entry) {
        const [access] = await rows(
            'SELECT a.access,s.administrator,s.owner_id FROM administrator a JOIN stores s ON s.store_id=? WHERE a.administrator_id=?',
            [entry.store_id, entry.administrator_id]
        );
        const BusinessError = require('../utils/BusinessError');
        if (
            !access ||
            (access.access !== 'ALL' &&
                (!access.access || String(access.access) !== String(access.administrator)))
        )
            throw new BusinessError('Anda tidak memiliki akses ke toko ini.');
        const permission = entry.type === 'user' ? 'set_user_session' : 'set_session';
        if (access.access !== 'ALL' && (await new Schema(db).has('administrator_permissions'))) {
            const [rule] = await rows(
                'SELECT allowed FROM administrator_permissions WHERE administrator_id=? AND permission=?',
                [entry.administrator_id, permission]
            );
            if (rule && !Number(rule.allowed))
                throw new BusinessError(
                    permission === 'set_user_session'
                        ? 'Anda tidak memiliki izin kelola user.'
                        : 'Anda tidak memiliki izin kelola toko.'
                );
        }
        const person = await user(entry.type === 'user' ? entry.user_id : access.owner_id);
        if (!person || Number(person.store_id) !== Number(entry.store_id))
            throw new BusinessError(
                entry.type === 'user'
                    ? 'User tidak aktif atau sudah pindah toko. Muat ulang halaman.'
                    : 'Manager toko belum tersedia atau sudah pindah toko. Periksa pengaturan toko.'
            );
        if (Number(person.user_id) !== Number(entry.user_id))
            throw new BusinessError('Manager toko telah berubah. Klik Kelola kembali dari Center.');
        return person;
    }
    return { user, credentials, store, createSession, deleteSession, consumeTicket, ticketUser };
}

module.exports = { ...forConnection(), forConnection, hash };
