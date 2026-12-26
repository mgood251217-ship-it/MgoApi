const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const Failure = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async hasVariantColumn(connection = db, schema = Failure.schemaFor(connection)) {
        return schema.has('failure', 'product_variant_id');
    },

    async globalReady(schema) {
        return (
            (await schema.has('global_products')) &&
            (await schema.has('global_product_variants')) &&
            (await schema.has('products', 'global_product_id')) &&
            (await schema.has('product_variants', 'global_variant_id'))
        );
    },

    async index(store, start, end, connection = db) {
        const [rows] = await connection.query(
            'SELECT f.*,m.name AS nama_mesin,m.type AS machine_type,u.name AS operator_name FROM failure f LEFT JOIN machine m ON f.machine_id=m.machine_id LEFT JOIN users u ON f.user_id=u.user_id WHERE f.store_id=? AND f.date BETWEEN ? AND ? ORDER BY f.date DESC',
            [store, start, end]
        );
        return rows;
    },

    async createFailure(data, connection = db, schema = Failure.schemaFor(connection)) {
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
        if (await Failure.hasVariantColumn(connection, schema)) {
            columns.push('product_variant_id');
            values.push(data.product_variant_id || null);
        }
        const [result] = await connection.query(
            `INSERT INTO failure (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
            values
        );
        return result.insertId;
    },

    async deleteFailure(id, store, connection = db) {
        const [result] = await connection.query(
            'DELETE FROM failure WHERE failure_id=? AND store_id=?',
            [id, store]
        );
        return result.affectedRows > 0;
    },

    async updateFailureInfo(data, connection = db) {
        await connection.query('UPDATE failure SET info=? WHERE failure_id=? AND store_id=?', [
            data.info,
            data.failure_id,
            data.store_id,
        ]);
        return true;
    },

    async products(ids, store, lock = false, connection = db, schema = Failure.schemaFor(connection)) {
        if (!ids.length) return [];
        const [products] = await connection.query(
            'SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON p.category_id=c.category_id AND c.store_id=p.store_id WHERE p.store_id=? AND p.product_id IN (?)' +
                (lock ? ' FOR UPDATE' : ''),
            [store, ids]
        );
        const ready = await Failure.globalReady(schema);
        const price =
            ready && (await schema.has('global_products', 'failed_price')) ? 'g.failed_price' : '0';
        let prices = [];
        if (ready) {
            [prices] = await connection.query(
                `SELECT p.product_id,${price} AS failed_price FROM products p JOIN global_products g ON g.id=p.global_product_id WHERE p.store_id=? AND p.product_id IN (?)`,
                [store, ids]
            );
        }
        const byId = new Map(prices.map((row) => [row.product_id, row.failed_price]));
        return products.map((row) => ({
            ...row,
            failed_price: byId.get(row.product_id) ?? 0,
        }));
    },

    async failureVariants(ids, store, connection = db, schema = Failure.schemaFor(connection)) {
        if (!ids.length) return [];
        const ready =
            (await Failure.globalReady(schema)) &&
            (await schema.has('global_products', 'failed_price')) &&
            (await schema.has('global_product_variants', 'failed_price')) &&
            (await Failure.hasVariantColumn(connection, schema));
        const [rows] = await connection.query(
            `SELECT v.id,v.product_id,v.options_json ${ready ? ',COALESCE(gv.failed_price,gp.failed_price,0) AS failed_price' : ''} FROM product_variants v JOIN products p ON p.product_id=v.product_id AND p.store_id=v.store_id ${ready ? 'LEFT JOIN global_products gp ON gp.id=p.global_product_id LEFT JOIN global_product_variants gv ON gv.id=v.global_variant_id AND gv.global_product_id=gp.id' : ''} WHERE v.store_id=? AND v.id IN (?)`,
            [store, ids]
        );
        return rows;
    },

    async finishings(ids, store, lock = false, connection = db, schema = Failure.schemaFor(connection)) {
        if (!ids.length) return [];
        const [finishings] = await connection.query(
            'SELECT * FROM finishings WHERE store_id=? AND finishing_id IN (?) ORDER BY finishing_id' +
                (lock ? ' FOR UPDATE' : ''),
            [store, [...ids].sort((a, b) => a - b)]
        );
        const ready =
            (await schema.has('global_finishings')) &&
            (await schema.has('finishings', 'global_finishing_id'));
        let prices = [];
        if (ready) {
            [prices] = await connection.query(
                'SELECT f.finishing_id,g.failed_price FROM finishings f JOIN global_finishings g ON g.id=f.global_finishing_id WHERE f.store_id=? AND f.finishing_id IN (?)',
                [store, ids]
            );
        }
        const byId = new Map(prices.map((row) => [row.finishing_id, row.failed_price]));
        return finishings.map((row) => ({
            ...row,
            failed_price: byId.get(row.finishing_id) ?? 0,
        }));
    },

    async reduceStock(table, id, store, quantity, connection = db) {
        if (!['products', 'finishings'].includes(table)) throw Error('Tabel stok tidak valid.');
        const column = table === 'products' ? 'product_id' : 'finishing_id';
        await connection.query(`UPDATE ${table} SET stock=stock-? WHERE ${column}=? AND store_id=?`, [
            quantity,
            id,
            store,
        ]);
    },
};

module.exports = Failure;