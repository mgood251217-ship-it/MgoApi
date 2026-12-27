const db = require('../../config/db');
const Schema = require('../Schema');

const schemas = new WeakMap();

const AdministratorAccess = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async available(connection = db) {
        return AdministratorAccess.schemaFor(connection).has('administrator_permissions');
    },

    async permissions(id, connection = db) {
        if (!(await AdministratorAccess.available(connection))) return {};
        const [rows] = await connection.query(
            'SELECT permission,allowed FROM administrator_permissions WHERE administrator_id=?',
            [id]
        );
        return Object.fromEntries(rows.map((row) => [row.permission, Number(row.allowed)]));
    },

    async administrators(connection = db) {
        return (
            await connection.query(
                'SELECT administrator_id,name,username,access FROM administrator ORDER BY name,administrator_id'
            )
        )[0];
    },

    async lock(id, connection = db) {
        return (
            await connection.query(
                'SELECT administrator_id,access FROM administrator WHERE administrator_id=? FOR UPDATE',
                [id]
            )
        )[0][0];
    },

    async save(id, key, allowed, connection = db) {
        await connection.query(
            'INSERT INTO administrator_permissions(administrator_id,permission,allowed) VALUES(?,?,?) ON DUPLICATE KEY UPDATE allowed=VALUES(allowed)',
            [id, key, allowed]
        );
    },
};

module.exports = AdministratorAccess;
