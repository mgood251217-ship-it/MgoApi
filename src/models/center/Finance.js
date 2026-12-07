const specs = {
    income: { table: 'income', id: 'income_id' },
    expenditures: { table: 'expenditures', id: 'expenditure_id' },
};
class Finance {
    constructor(db) {
        this.db = db;
    }
    filter(access, store) {
        return store
            ? { sql: ' AND s.store_id=?', params: [store] }
            : access === 'ALL'
              ? { sql: '', params: [] }
              : { sql: ' AND s.administrator=?', params: [access] };
    }
    async listing(access, store, input) {
        const scope = this.filter(access, store);
        const [finances] = await this.db.query(
            'SELECT f.*,s.name AS store_name,s.branch FROM finance f JOIN stores s ON s.store_id=f.store_id WHERE f.date BETWEEN ? AND ?' +
                scope.sql +
                ' ORDER BY f.date DESC',
            [input.start, input.end, ...scope.params]
        );
        const [expenditures] = await this.db.query(
            "SELECT e.*,s.name AS store_name,CASE WHEN e.expenditure_category_id=0 THEN 'Lainnya' ELSE ec.name END AS expenditure_category_name FROM expenditures e JOIN stores s ON s.store_id=e.store_id LEFT JOIN expenditure_categories ec ON ec.id=e.expenditure_category_id WHERE e.date BETWEEN ? AND ?" +
                scope.sql +
                ' ORDER BY e.date DESC',
            [input.from, input.until, ...scope.params]
        );
        const [incomes] = await this.db.query(
            'SELECT i.*,s.name AS store_name FROM income i JOIN stores s ON s.store_id=i.store_id WHERE i.date BETWEEN ? AND ?' +
                scope.sql +
                ' ORDER BY i.date DESC',
            [input.from, input.until, ...scope.params]
        );
        const [categories] = await this.db.query(
            'SELECT id,name FROM expenditure_categories WHERE id<>0 ORDER BY name'
        );
        return { finances, expenditures, incomes, expenditure_categories: categories };
    }
    spec(kind) {
        if (!Object.hasOwn(specs, kind)) throw Error('Invalid finance table');
        return specs[kind];
    }
    async find(kind, id, store) {
        const spec = this.spec(kind);
        return (
            await this.db.query(
                `SELECT * FROM ${spec.table} WHERE ${spec.id}=? AND store_id=? FOR UPDATE`,
                [id, store]
            )
        )[0][0];
    }
    async delete(kind, id) {
        const spec = this.spec(kind);
        await this.db.query(`DELETE FROM ${spec.table} WHERE ${spec.id}=?`, [id]);
    }
    async update(kind, id, data) {
        const spec = this.spec(kind),
            keys = ['nominal', 'information', 'date'];
        if (kind === 'expenditures') keys.push('expenditure_category_id');
        await this.db.query(
            `UPDATE ${spec.table} SET ${keys.map((key) => key + '=?').join(',')} WHERE ${spec.id}=?`,
            [...keys.map((key) => data[key]), id]
        );
    }
    async category(id) {
        return (
            await this.db.query('SELECT id FROM expenditure_categories WHERE id=?', [id])
        )[0][0];
    }
}
module.exports = Finance;
