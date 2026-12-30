const pool = require('../config/db');
const tableColumns = require('../utils/tableColumns');

const FinishingMigration = {
    async rows(table, store, source, csv, snapshot, db = pool) {
        const columns = await tableColumns(table);
        if (!columns.has('store_id') || !columns.has(csv)) return [];
        let condition = `FIND_IN_SET(CAST(? AS BINARY),CAST(REPLACE(\`${csv}\`,' ','') AS BINARY))>0`;
        const params = [store, source];
        if (snapshot && columns.has(snapshot)) {
            condition += ` OR \`${snapshot}\` LIKE ?`;
            params.push('%' + source + '%');
        }
        const [rows] = await db.query(
            `SELECT * FROM \`${table}\` WHERE store_id=? AND (${condition}) FOR UPDATE`,
            params
        );
        return rows;
    },

    async linkedProducts(store, id, db = pool) {
        const [rows] = await db.query(
            `SELECT product_id,finishing_ids FROM products WHERE store_id=?
      AND (JSON_CONTAINS(finishing_ids,?,'$') OR JSON_CONTAINS(finishing_ids,JSON_QUOTE(?),'$')) FOR UPDATE`,
            [store, String(id), String(id)]
        );
        return rows;
    },
};

module.exports = FinishingMigration;
