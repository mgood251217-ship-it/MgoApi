const pool = require('../../config/db');
const Schema = require('../Schema');

const schemas = new WeakMap();

const User = {
    schemaFor() {
        if (!schemas.has(pool)) schemas.set(pool, new Schema(pool));
        return schemas.get(pool);
    },

    async productionAvailable(schema = User.schemaFor()) {
        return schema.has('users', 'production_sections');
    },

    async listing(access, deleted = false, schema = User.schemaFor()) {
        const production = (await User.productionAvailable(schema))
            ? 'u.production_sections'
            : 'NULL AS production_sections';
        return (
            await pool.query(
                `SELECT u.user_id,u.name,u.username,u.initial,u.role,${production},u.picture,u.store_id,s.name AS store_name,(SELECT COUNT(*) FROM orders o WHERE o.user_id=u.user_id AND o.store_id=u.store_id) AS order_count FROM users u LEFT JOIN stores s ON s.store_id=u.store_id WHERE u.is_deleted=? ${access === 'ALL' ? '' : 'AND s.administrator=?'} ORDER BY ${deleted ? 'u.name' : 's.name,u.name'}`,
                [Number(deleted), ...(access === 'ALL' ? [] : [access])]
            )
        )[0];
    },

    async find(id, lock = false, schema = User.schemaFor()) {
        const production = (await User.productionAvailable(schema))
            ? 'production_sections'
            : 'NULL AS production_sections';
        return (
            await pool.query(
                `SELECT user_id,store_id,name,role,picture,is_deleted,${production} FROM users WHERE user_id=?${lock ? ' FOR UPDATE' : ''}`,
                [id]
            )
        )[0][0];
    },

    async duplicate(username, id = 0) {
        return (
            (
                await pool.query(
                    'SELECT user_id FROM users WHERE LOWER(username)=LOWER(?) AND is_deleted=0 AND user_id<>? LIMIT 1',
                    [username, id]
                )
            )[0].length > 0
        );
    },

    async save(data, id = null, schema = User.schemaFor()) {
        const fields = ['name', 'username', 'initial', 'role', 'store_id'];
        if (data.password !== undefined) fields.push('password');
        if (data.picture !== undefined) fields.push('picture');
        if (await User.productionAvailable(schema)) fields.push('production_sections');
        const values = fields.map((key) => data[key]);
        if (id) {
            await pool.query(
                `UPDATE users SET ${fields.map((key) => key + '=?').join(',')} WHERE user_id=?`,
                [...values, id]
            );
            return id;
        }
        return (
            await pool.query(
                `INSERT INTO users(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`,
                values
            )
        )[0].insertId;
    },

    async deleted(id, value) {
        await pool.query('UPDATE users SET is_deleted=? WHERE user_id=?', [value, id]);
    },

    async move(id, store) {
        await pool.query('UPDATE users SET store_id=? WHERE user_id=?', [store, id]);
    },

    async migrate(source, target, store) {
        return (
            await pool.query('UPDATE orders SET user_id=? WHERE store_id=? AND user_id=?', [
                target,
                store,
                source,
            ])
        )[0].affectedRows;
    },
};

module.exports = User;
