const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const ProductPromotion = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    eligible(product) {
        const time =
            String(product.category || '')
                .trim()
                .toUpperCase() === 'JASA' &&
            ['SETTING', 'POTONG AKRILIK'].includes(
                String(product.name || '')
                    .trim()
                    .toUpperCase()
            );
        return (
            !time &&
            String(product.unit_type || '')
                .trim()
                .toUpperCase() === 'PCS'
        );
    },

    async rulesForProducts(
        store,
        ids,
        connection = db,
        schema = ProductPromotion.schemaFor(connection)
    ) {
        if (!ids.length || !(await schema.has('product_promotions'))) return [];
        const [rows] = await connection.query(
            'SELECT product_id,buy_quantity,free_quantity FROM product_promotions WHERE store_id=? AND product_id IN (?)',
            [store, ids]
        );
        return rows;
    },

    calculate(rule, quantity) {
        const buy = Number(rule.buy_quantity),
            free = Number(rule.free_quantity),
            qty = Math.trunc(Number(quantity));
        if (
            ![buy, free, qty].every(Number.isSafeInteger) ||
            buy < 1 ||
            free < 1 ||
            qty < 1 ||
            buy > 1000000 ||
            free > 1000000
        )
            throw Error('Aturan atau jumlah promo tidak valid.');
        const bonus =
            Math.floor(qty / (buy + free)) * free + Math.max(0, (qty % (buy + free)) - buy);
        return {
            buy_quantity: buy,
            free_quantity: free,
            quantity: qty,
            paid_quantity: qty - bonus,
            bonus_quantity: bonus,
        };
    },
};

module.exports = ProductPromotion;
