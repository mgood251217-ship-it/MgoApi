const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const FinishingMigration = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async rows(
        table,
        store,
        source,
        csv,
        snapshot,
        connection = db,
        schema = FinishingMigration.schemaFor(connection)
    ) {
        const columns = await schema.columns(table);
        if (!columns.has('store_id') || !columns.has(csv)) return [];
        let condition = `FIND_IN_SET(CAST(? AS BINARY),CAST(REPLACE(\`${csv}\`,' ','') AS BINARY))>0`;
        const params = [store, source];
        if (snapshot && columns.has(snapshot)) {
            condition += ` OR \`${snapshot}\` LIKE ?`;
            params.push('%' + source + '%');
        }
        const [rows] = await connection.query(
            `SELECT * FROM \`${table}\` WHERE store_id=? AND (${condition}) FOR UPDATE`,
            params
        );
        return rows;
    },

    async linkedProducts(
        store,
        id,
        connection = db,
        schema = FinishingMigration.schemaFor(connection)
    ) {
        if (!(await schema.has('products', 'finishing_ids'))) {
            const e = Error('Jalankan migrasi products.finishing_ids terlebih dahulu.');
            e.business = true;
            throw e;
        }
        const [rows] = await connection.query(
            `SELECT product_id,finishing_ids FROM products WHERE store_id=?
      AND (JSON_CONTAINS(finishing_ids,?,'$') OR JSON_CONTAINS(finishing_ids,JSON_QUOTE(?),'$')) FOR UPDATE`,
            [store, String(id), String(id)]
        );
        return rows;
    },
};

module.exports = FinishingMigration;