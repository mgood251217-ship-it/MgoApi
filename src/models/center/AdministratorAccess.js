const pool = require('../../config/db');
const Schema = require('../Schema');

const schemas = new WeakMap();

const AdministratorAccess = {
    schemaFor() {
        if (!schemas.has(pool)) schemas.set(pool, new Schema(pool));
        return schemas.get(pool);
    },

    async available() {
        return AdministratorAccess.schemaFor().has('administrator_permissions');
    },

    async permissions(id) {
        if (!(await AdministratorAccess.available(pool))) return {};
        const [rows] = await pool.query(
            'SELECT permission,allowed FROM administrator_permissions WHERE administrator_id=?',
            [id]
        );
        return Object.fromEntries(rows.map((row) => [row.permission, Number(row.allowed)]));
    },

    async administrators() {
        return (
            await pool.query(
                'SELECT administrator_id,name,username,access FROM administrator ORDER BY name,administrator_id'
            )
        )[0];
    },

    async lock(id) {
        return (
            await pool.query(
                'SELECT administrator_id,access FROM administrator WHERE administrator_id=? FOR UPDATE',
                [id]
            )
        )[0][0];
    },

    async save(id, key, allowed) {
        await pool.query(
            'INSERT INTO administrator_permissions(administrator_id,permission,allowed) VALUES(?,?,?) ON DUPLICATE KEY UPDATE allowed=VALUES(allowed)',
            [id, key, allowed]
        );
    },
};

module.exports = AdministratorAccess;
