const pool = require('../config/db');
const Schema = require('./Schema');

function forConnection(db = pool) {
    const schema = new Schema(db);
    const rows = async (sql, values = []) => (await db.query(sql, values))[0];
    async function hasVariantColumn() {
        return schema.has('failure', 'product_variant_id');
    }
    async function index(store, start, end) {
        return rows(
            'SELECT f.*,m.name AS nama_mesin,m.type AS machine_type,u.name AS operator_name FROM failure f LEFT JOIN machine m ON f.machine_id=m.machine_id LEFT JOIN users u ON f.user_id=u.user_id WHERE f.store_id=? AND f.date BETWEEN ? AND ? ORDER BY f.date DESC',
            [store, start, end]
        );
    }
    async function createFailure(data) {
        const columns = [
            'user_id',
            'store_id',
            'nomorator',
            'customer_name',
            'machine_id',
            'product_id',
            'judul',
            'size',
            'quantity',
            'finishing',
            'date',
            'failure_cause_other',
            'loss_burden',
            'info',
            'failure_reason_ids',
        ];
        const values = [
            data.user_id_fail,
            data.store_id,
            data.nomorator,
            data.customer_name,
            data.machine_id,
            data.product_id,
            data.judul,
            data.size,
            data.quantity,
            data.finishing_str,
            data.date,
            data.failure_cause_other,
            data.loss_burden,
            data.info,
            data.failure_reason_ids,
        ];
        if (await hasVariantColumn()) {
            columns.push('product_variant_id');
            values.push(data.product_variant_id || null);
        }
        const result = await rows(
            `INSERT INTO failure (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
            values
        );
        return result.insertId;
    }
    async function deleteFailure(id, store) {
        return (
            (await rows('DELETE FROM failure WHERE failure_id=? AND store_id=?', [id, store]))
                .affectedRows > 0
        );
    }
    async function updateFailureInfo(data) {
        await rows('UPDATE failure SET info=? WHERE failure_id=? AND store_id=?', [
            data.info,
            data.failure_id,
            data.store_id,
        ]);
        return true;
    }
    async function globalReady() {
        return (
            (await schema.has('global_products')) &&
            (await schema.has('global_product_variants')) &&
            (await schema.has('products', 'global_product_id')) &&
            (await schema.has('product_variants', 'global_variant_id'))
        );
    }
    async function products(ids, store, lock = false) {
        if (!ids.length) return [];
        const products = await rows(
            'SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON p.category_id=c.category_id AND c.store_id=p.store_id WHERE p.store_id=? AND p.product_id IN (?)' +
                (lock ? ' FOR UPDATE' : ''),
            [store, ids]
        );
        const ready = await globalReady(),
            price =
                ready && (await schema.has('global_products', 'failed_price'))
                    ? 'g.failed_price'
                    : '0';
        const prices = ready
            ? await rows(
                  `SELECT p.product_id,${price} AS failed_price FROM products p JOIN global_products g ON g.id=p.global_product_id WHERE p.store_id=? AND p.product_id IN (?)`,
                  [store, ids]
              )
            : [];
        const byId = new Map(prices.map((row) => [row.product_id, row.failed_price]));
        return products.map((row) => ({
            ...row,
            failed_price: byId.get(row.product_id) ?? 0,
        }));
    }
    async function failureVariants(ids, store) {
        if (!ids.length) return [];
        const ready =
            (await globalReady()) &&
            (await schema.has('global_products', 'failed_price')) &&
            (await schema.has('global_product_variants', 'failed_price')) &&
            (await hasVariantColumn());
        return rows(
            `SELECT v.id,v.product_id,v.options_json ${ready ? ',COALESCE(gv.failed_price,gp.failed_price,0) AS failed_price' : ''} FROM product_variants v JOIN products p ON p.product_id=v.product_id AND p.store_id=v.store_id ${ready ? 'LEFT JOIN global_products gp ON gp.id=p.global_product_id LEFT JOIN global_product_variants gv ON gv.id=v.global_variant_id AND gv.global_product_id=gp.id' : ''} WHERE v.store_id=? AND v.id IN (?)`,
            [store, ids]
        );
    }
    async function finishings(ids, store, lock = false) {
        if (!ids.length) return [];
        const result = await rows(
            'SELECT * FROM finishings WHERE store_id=? AND finishing_id IN (?) ORDER BY finishing_id' +
                (lock ? ' FOR UPDATE' : ''),
            [store, [...ids].sort((a, b) => a - b)]
        );
        const ready =
            (await schema.has('global_finishings')) &&
            (await schema.has('finishings', 'global_finishing_id'));
        const prices = ready
            ? await rows(
                  'SELECT f.finishing_id,g.failed_price FROM finishings f JOIN global_finishings g ON g.id=f.global_finishing_id WHERE f.store_id=? AND f.finishing_id IN (?)',
                  [store, ids]
              )
            : [];
        const byId = new Map(prices.map((row) => [row.finishing_id, row.failed_price]));
        return result.map((row) => ({
            ...row,
            failed_price: byId.get(row.finishing_id) ?? 0,
        }));
    }
    async function reduceStock(table, id, store, quantity) {
        if (!['products', 'finishings'].includes(table)) throw Error('Tabel stok tidak valid.');
        const column = table === 'products' ? 'product_id' : 'finishing_id';
        await rows(`UPDATE ${table} SET stock=stock-? WHERE ${column}=? AND store_id=?`, [
            quantity,
            id,
            store,
        ]);
    }
    return {
        hasVariantColumn,
        index,
        createFailure,
        deleteFailure,
        updateFailureInfo,
        products,
        failureVariants,
        finishings,
        reduceStock,
    };
}

module.exports = {
    ...forConnection(),
    forConnection,
};
