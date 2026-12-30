const pool = require('../config/db');

const cache = new Map();

module.exports = async function tableColumns(table) {
    if (!cache.has(table))
        cache.set(
            table,
            pool
                .query(
                    'SELECT COLUMN_NAME,COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? ORDER BY ORDINAL_POSITION',
                    [table]
                )
                .then(([rows]) => new Map(rows.map((row) => [row.COLUMN_NAME, row.COLUMN_KEY])))
        );
    return cache.get(table);
};
