class GlobalFinishing {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
    }

    async pricesForFinishings(ids, store) {
        if (
            !ids.length ||
            !(await this.schema.has('global_finishings')) ||
            !(await this.schema.has('finishings', 'global_finishing_id'))
        )
            return [];
        const [rows] = await this.db.query(
            `SELECT f.finishing_id, g.id AS global_finishing_id, g.name AS global_name,
      g.maklun_price AS reasonable_price, g.failed_price FROM finishings f JOIN global_finishings g ON g.id=f.global_finishing_id
      WHERE f.store_id=? AND f.finishing_id IN (?)`,
            [store, ids]
        );
        return rows;
    }
}

module.exports = GlobalFinishing;
