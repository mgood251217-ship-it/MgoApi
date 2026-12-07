class FinishingMigration {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
    }

    async rows(table, store, source, csv, snapshot) {
        const columns = await this.schema.columns(table);
        if (!columns.has('store_id') || !columns.has(csv)) return [];
        let condition = `FIND_IN_SET(CAST(? AS BINARY),CAST(REPLACE(\`${csv}\`,' ','') AS BINARY))>0`;
        const params = [store, source];
        if (snapshot && columns.has(snapshot)) {
            condition += ` OR \`${snapshot}\` LIKE ?`;
            params.push('%' + source + '%');
        }
        const [rows] = await this.db.query(
            `SELECT * FROM \`${table}\` WHERE store_id=? AND (${condition}) FOR UPDATE`,
            params
        );
        return rows;
    }

    async linkedProducts(store, id) {
        if (!(await this.schema.has('products', 'finishing_ids'))) {
            const e = Error('Jalankan migrasi products.finishing_ids terlebih dahulu.');
            e.business = true;
            throw e;
        }
        const [rows] = await this.db.query(
            `SELECT product_id,finishing_ids FROM products WHERE store_id=?
      AND (JSON_CONTAINS(finishing_ids,?,'$') OR JSON_CONTAINS(finishing_ids,JSON_QUOTE(?),'$')) FOR UPDATE`,
            [store, String(id), String(id)]
        );
        return rows;
    }
}

module.exports = FinishingMigration;
