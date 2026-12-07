const Schema = require('../Schema');

class AdministratorAccess {
    constructor(db) {
        this.db = db;
    }
    available() {
        return new Schema(this.db).has('administrator_permissions');
    }
    async permissions(id) {
        if (!(await this.available())) return {};
        const [rows] = await this.db.query(
            'SELECT permission,allowed FROM administrator_permissions WHERE administrator_id=?',
            [id]
        );
        return Object.fromEntries(rows.map((row) => [row.permission, Number(row.allowed)]));
    }
    async administrators() {
        return (
            await this.db.query(
                'SELECT administrator_id,name,username,access FROM administrator ORDER BY name,administrator_id'
            )
        )[0];
    }
    async lock(id) {
        return (
            await this.db.query(
                'SELECT administrator_id,access FROM administrator WHERE administrator_id=? FOR UPDATE',
                [id]
            )
        )[0][0];
    }
    async save(id, key, allowed) {
        await this.db.query(
            'INSERT INTO administrator_permissions(administrator_id,permission,allowed) VALUES(?,?,?) ON DUPLICATE KEY UPDATE allowed=VALUES(allowed)',
            [id, key, allowed]
        );
    }
}
module.exports = AdministratorAccess;
