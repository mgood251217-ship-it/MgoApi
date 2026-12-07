class FailureReason {
    constructor(db) {
        this.db = db;
    }

    async getAll() {
        const [rows] = await this.db.query(
            "SELECT failure_reason_id,type,name FROM failure_reasons WHERE type IN ('design','print','finishing') ORDER BY type,name"
        );
        return rows.map((row) => ({
            ...row,
            failure_reason_id: String(row.failure_reason_id),
        }));
    }

    async getByIds(ids) {
        if (!ids.length) return [];
        return (
            await this.db.query(
                'SELECT failure_reason_id,type,name FROM failure_reasons WHERE failure_reason_id IN (?)',
                [ids]
            )
        )[0];
    }

    async findOrCreate(type, name) {
        const [result] = await this.db.query(
            'INSERT INTO failure_reasons(type,name) VALUES(?,?) ON DUPLICATE KEY UPDATE failure_reason_id=LAST_INSERT_ID(failure_reason_id)',
            [type, name]
        );
        return result.insertId;
    }
}

module.exports = FailureReason;
