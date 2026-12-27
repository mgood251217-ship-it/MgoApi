const pool = require('../config/db');

const metadata = new Map();

const Schema = {
    async columns(table) {
        if (!metadata.has(table))
            metadata.set(
                table,
                pool
                    .query(
                        'SELECT COLUMN_NAME, COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? ORDER BY ORDINAL_POSITION',
                        [table]
                    )
                    .then(([rows]) => new Map(rows.map((row) => [row.COLUMN_NAME, row.COLUMN_KEY])))
            );
        return metadata.get(table);
    },

    async has(table, ...columns) {
        const found = await Schema.columns(table);
        return found.size > 0 && columns.every((column) => found.has(column));
    },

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
        if (!ids.length || !(await Schema.has(table))) return {};
        const [rows] = await pool.query(
            `SELECT product_id,COUNT(*) AS total FROM ${table} WHERE store_id=? AND product_id IN (?) GROUP BY product_id`,
            [store, ids]
        );
        return Object.fromEntries(rows.map((row) => [row.product_id, Number(row.total)]));
    },
};

module.exports = Schema;
