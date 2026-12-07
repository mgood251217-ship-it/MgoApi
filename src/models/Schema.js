// Cache metadata per request/transaction, bukan permanen lintas perubahan skema.
class Schema {
    constructor(db) {
        this.db = db;
        this.metadata = new Map();
    }

    async columns(table) {
        if (!this.metadata.has(table))
            this.metadata.set(
                table,
                this.db
                    .query(
                        'SELECT COLUMN_NAME, COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? ORDER BY ORDINAL_POSITION',
                        [table]
                    )
                    .then(([rows]) => new Map(rows.map((row) => [row.COLUMN_NAME, row.COLUMN_KEY])))
            );
        return this.metadata.get(table);
    }

    async has(table, ...columns) {
        const found = await this.columns(table);
        return found.size > 0 && columns.every((column) => found.has(column));
    }

    async counts(table, store, ids) {
        if (
            ![
                'product_package',
                'product_finishing_prices',
                'product_laser_conversion',
                'product_bundles',
                'product_variants',
            ].includes(table)
        )
            throw Error('Tabel katalog tidak valid.');
        if (!ids.length || !(await this.has(table))) return {};
        const [rows] = await this.db.query(
            `SELECT product_id,COUNT(*) AS total FROM ${table} WHERE store_id=? AND product_id IN (?) GROUP BY product_id`,
            [store, ids]
        );
        return Object.fromEntries(rows.map((row) => [row.product_id, Number(row.total)]));
    }
}

module.exports = Schema;
