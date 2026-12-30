const Base = require('../FinishingMigration');

const FinishingMigration = {
    ...Base,

    async rows(table, store, source, csv, snapshot) {
        return Base.rows(table, store, source, csv, snapshot);
    },

    async linkedProducts(store, id) {
        return Base.linkedProducts(store, id);
    },

    async updateRow(table, row, data) {
        if (
            ![
                'product_package',
                'product_finishing_prices',
                'product_laser_conversion',
                'order_items',
                'deleted_order_items',
                'failure',
            ].includes(table)
        )
            throw Error('Invalid finishing reference');
        const columns = await require('../../utils/tableColumns')(table),
            fields = Object.keys(data),
            keys = [...columns].filter(([, value]) => value === 'PRI').map(([key]) => key);
        if (!keys.length)
            keys.push(
                ...['order_item_id', 'failure_id', 'id'].filter((k) => columns.has(k)).slice(0, 1)
            );
        if (!keys.length || fields.some((f) => !columns.has(f) || !/^\w+$/.test(f)))
            throw Error('Invalid finishing reference identity');
        await pool.query(
            `UPDATE ${table} SET ${fields.map((f) => f + '=?').join(',')} WHERE store_id=? AND ${keys.map((k) => '`' + k + '` <=> ?').join(' AND ')}`,
            [...Object.values(data), row.store_id, ...keys.map((k) => row[k])]
        );
    },
};

module.exports = FinishingMigration;
