const db = require('../../config/db');
const BusinessError = require('../../utils/BusinessError');

const Store = {
    async visible(access, connection = db, detail = false) {
        const fields = detail
            ? 's.*,u.name AS owner_name,(SELECT COUNT(*) FROM users emp WHERE emp.store_id=s.store_id AND emp.is_deleted=0) AS total_karyawan'
            : 's.store_id,s.name,s.administrator';
        return (
            await connection.query(
                `SELECT ${fields} FROM stores s ${detail ? 'LEFT JOIN users u ON u.user_id=s.owner_id' : ''} ${access === 'ALL' ? '' : 'WHERE s.administrator=?'} ORDER BY s.name,s.store_id`,
                access === 'ALL' ? [] : [access]
            )
        )[0];
    },

    async authorize(id, administrator, connection = db, lock = false) {
        const [[row]] = await connection.query(
            'SELECT s.*,a.access AS administrator_access FROM stores s JOIN administrator a ON a.administrator_id=? WHERE s.store_id=?' +
                (lock ? ' FOR UPDATE' : ''),
            [administrator, id]
        );
        if (!row) throw new BusinessError('Toko tidak ditemukan.');
        if (
            row.administrator_access !== 'ALL' &&
            (!row.administrator_access || String(row.administrator) !== row.administrator_access)
        ) {
            const error = new BusinessError('Anda tidak memiliki akses ke toko ini.');
            error.status = 403;
            throw error;
        }
        return row;
    },

    async users(access, connection = db) {
        return (
            await connection.query(
                `SELECT u.user_id,u.name,u.username FROM users u JOIN stores s ON s.store_id=u.store_id WHERE u.is_deleted=0 ${access === 'ALL' ? '' : 'AND s.administrator=?'} ORDER BY u.name`,
                access === 'ALL' ? [] : [access]
            )
        )[0];
    },

    async save(data, connection = db, id = null) {
        const fields = ['name', 'address', 'nomor', 'branch', 'owner_id', 'email'];
        if (!id) fields.push('logo', 'administrator');
        const values = fields.map((key) => data[key]);
        if (id) {
            await connection.query(
                `UPDATE stores SET ${fields.map((key) => key + '=?').join(',')} WHERE store_id=?`,
                [...values, id]
            );
            return id;
        }
        return (
            await connection.query(
                `INSERT INTO stores(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`,
                values
            )
        )[0].insertId;
    },

    async owner(user, store, connection = db) {
        await connection.query(
            "UPDATE users SET store_id=?,role='MANAGER' WHERE user_id=? AND is_deleted=0",
            [store, user]
        );
    },
};

module.exports = Store;
