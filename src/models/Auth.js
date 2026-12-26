const pool = require('../config/db');
const crypto = require('crypto');
const Schema = require('./Schema');
const BusinessError = require('../utils/BusinessError');

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

const Auth = {
    hash,

    async rows(sql, args = [], connection = pool) {
        return (await connection.query(sql, args))[0];
    },

    async user(id, connection = pool) {
        const schema = new Schema(connection),
            field = (await schema.has('users', 'production_sections'))
                ? 'production_sections'
                : 'NULL AS production_sections';
        return (
            (
                await Auth.rows(
                    `SELECT user_id,username,name,store_id,initial,role,picture,${field} FROM users WHERE user_id=? AND is_deleted=0`,
                    [id],
                    connection
                )
            )[0] || null
        );
    },

    async credentials(username, connection = pool) {
        return (
            (
                await Auth.rows(
                    'SELECT user_id,password FROM users WHERE LOWER(username)=? AND is_deleted=0',
                    [username],
                    connection
                )
            )[0] || null
        );
    },

    async store(id, connection = pool) {
        return (
            (
                await Auth.rows(
                    'SELECT store_id,name,logo,email,address FROM stores WHERE store_id=?',
                    [id],
                    connection
                )
            )[0] || null
        );
    },

    async createSession(sid, person, expires, administrator = null, connection = pool) {
        await Auth.rows(
            'DELETE FROM mgo_auth_sessions WHERE expires_at<=?',
            [Math.floor(Date.now() / 1000)],
            connection
        );
        await Auth.rows(
            'INSERT INTO mgo_auth_sessions(id,user_id,store_id,administrator_id,expires_at) VALUES(?,?,?,?,?)',
            [hash(sid), person.user_id, person.store_id, administrator, expires],
            connection
        );
    },

    async deleteSession(sid, connection = pool) {
        if (sid)
            await Auth.rows('DELETE FROM mgo_auth_sessions WHERE id=?', [hash(sid)], connection);
    },

    async consumeTicket(ticket) {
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
    },

    async ticketUser(entry, connection = pool) {
        const [access] = await Auth.rows(
            'SELECT a.access,s.administrator,s.owner_id FROM administrator a JOIN stores s ON s.store_id=? WHERE a.administrator_id=?',
            [entry.store_id, entry.administrator_id],
            connection
        );
        if (
            !access ||
            (access.access !== 'ALL' &&
                (!access.access || String(access.access) !== String(access.administrator)))
        )
            throw new BusinessError('Anda tidak memiliki akses ke toko ini.');
        const permission = entry.type === 'user' ? 'set_user_session' : 'set_session';
        if (access.access !== 'ALL' && (await new Schema(connection).has('administrator_permissions'))) {
            const [rule] = await Auth.rows(
                'SELECT allowed FROM administrator_permissions WHERE administrator_id=? AND permission=?',
                [entry.administrator_id, permission],
                connection
            );
            if (rule && !Number(rule.allowed))
                throw new BusinessError(
                    permission === 'set_user_session'
                        ? 'Anda tidak memiliki izin kelola user.'
                        : 'Anda tidak memiliki izin kelola toko.'
                );
        }
        const person = await Auth.user(
            entry.type === 'user' ? entry.user_id : access.owner_id,
            connection
        );
        if (!person || Number(person.store_id) !== Number(entry.store_id))
            throw new BusinessError(
                entry.type === 'user'
                    ? 'User tidak aktif atau sudah pindah toko. Muat ulang halaman.'
                    : 'Manager toko belum tersedia atau sudah pindah toko. Periksa pengaturan toko.'
            );
        if (Number(person.user_id) !== Number(entry.user_id))
            throw new BusinessError('Manager toko telah berubah. Klik Kelola kembali dari Center.');
        return person;
    },

    forConnection(connection = pool) {
        return {
            user: (id) => Auth.user(id, connection),
            credentials: (username) => Auth.credentials(username, connection),
            store: (id) => Auth.store(id, connection),
            createSession: (sid, person, expires, administrator = null) =>
                Auth.createSession(sid, person, expires, administrator, connection),
            deleteSession: (sid) => Auth.deleteSession(sid, connection),
            consumeTicket: Auth.consumeTicket,
            ticketUser: (entry) => Auth.ticketUser(entry, connection),
        };
    },
};

module.exports = Auth;
