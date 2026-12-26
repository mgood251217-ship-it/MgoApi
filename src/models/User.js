const db = require('../config/db');
const { hashPassword } = require('../utils/password');
const Schema = require('./Schema');

const User = {
    async hasProductionSections(schema = new Schema(db)) {
        return schema.has('users', 'production_sections');
    },

    async getProductionSettings(id, storeId, schema = new Schema(db)) {
        const field = (await User.hasProductionSections(schema))
            ? 'production_sections'
            : 'NULL AS production_sections';
        const [[row]] = await db.query(
            `SELECT user_id,role,picture,${field} FROM users WHERE user_id=? AND store_id=? AND is_deleted=0`,
            [id, storeId]
        );
        return row || null;
    },

    async updateUser(data, schema = new Schema(db)) {
        const fields = ['name=?', 'username=?', 'role=?', 'initial=?', 'picture=?'];
        const values = [data.name, data.username, data.role, data.initial, data.picture];
        if (data.password && data.password !== '0') {
            fields.push('password=?');
            values.push(await hashPassword(data.password));
        }
        if (data.production_sections != null && (await User.hasProductionSections(schema))) {
            fields.push('production_sections=?');
            values.push(data.production_sections);
        }
        const [result] = await db.query(
            `UPDATE users SET ${fields.join(',')} WHERE user_id=? AND store_id=? AND is_deleted=0`,
            [...values, data.id, data.store_id]
        );
        return result.affectedRows > 0;
    },

    async getUsersInitial(storeId, connection = db) {
        const [rows] = await connection.query(
            'SELECT user_id, initial FROM users WHERE store_id = ? AND is_deleted = 0',
            [storeId]
        );
        const users = {};
        rows.forEach((user) => {
            users[user.user_id] = user.initial;
        });
        return rows.length ? users : null;
    },

    async getOneValue(id, column) {
        const allowedColumns = ['name', 'username', 'role', 'initial', 'picture'];
        if (!allowedColumns.includes(column)) return '';
        const [rows] = await db.query(`SELECT \`${column}\` FROM users WHERE user_id = ?`, [id]);
        return rows[0] ? rows[0][column] : '';
    },

    async getUsersByStoreId(storeId, schema = new Schema(db)) {
        const field = (await User.hasProductionSections(schema))
            ? 'production_sections'
            : 'NULL AS production_sections';
        const [rows] = await db.query(
            `SELECT user_id,name,username,role,initial,picture,store_id,${field} FROM users WHERE store_id=? AND is_deleted=0`,
            [storeId]
        );
        return rows;
    },

    async getUserByUsername(username) {
        const [rows] = await db.query(
            'SELECT user_id, username, name, store_id, initial, role, picture FROM users WHERE LOWER(username) = ? AND is_deleted = 0',
            [username]
        );
        return rows[0] || null;
    },

    async getUserAuthData(username) {
        const [rows] = await db.query(
            'SELECT password, store_id FROM users WHERE LOWER(username) = ? AND is_deleted = 0',
            [username]
        );
        return rows[0] || null;
    },

    async checkUser(username) {
        const [rows] = await db.query(
            'SELECT 1 FROM users WHERE username = ? AND is_deleted = 0',
            [username]
        );
        return rows.length > 0;
    },

    async checkValidOperator(userId, storeId) {
        const [rows] = await db.query(
            'SELECT user_id FROM users WHERE user_id = ? AND store_id = ? AND is_deleted = 0',
            [userId, storeId]
        );
        return rows.length > 0;
    },

    async checkDuplicateUser(data) {
        const [rows] = await db.query('SELECT 1 FROM users WHERE username = ? AND user_id != ?', [
            data.username,
            data.id,
        ]);
        return rows.length > 0;
    },

    async getUserMode(userId) {
        const [rows] = await db.query('SELECT mode FROM user_setting WHERE user_id = ?', [userId]);
        return rows[0] ? Number(rows[0].mode) : 0;
    },
};

module.exports = User;
