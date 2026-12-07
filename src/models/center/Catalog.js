const Schema = require('../Schema');

const tables = new Set([
    'categories',
    'products',
    'finishings',
    'product_variants',
    'product_variant_components',
    'production_components',
    'product_package',
    'product_price_tiers',
    'product_variant_price_tiers',
    'product_laser_conversion',
    'product_bundles',
    'product_bundle_items',
]);
class Catalog {
    constructor(db) {
        this.db = db;
        this.schema = new Schema(db);
    }
    async rows(table, store) {
        if (!tables.has(table)) throw Error('Invalid catalog table');
        const order =
            table === 'categories'
                ? 'category_id'
                : table === 'products'
                  ? 'product_id'
                  : table === 'finishings'
                    ? 'finishing_id'
                    : (await this.schema.has(table, 'id'))
                      ? 'id'
                      : 'product_id';
        return (
            await this.db.query(
                `SELECT * FROM \`${table}\` WHERE store_id=? ORDER BY ${order} FOR UPDATE`,
                [store]
            )
        )[0];
    }
    async insert(table, row) {
        if (!tables.has(table)) throw Error('Invalid catalog table');
        const columns = await this.schema.columns(table);
        const identity =
            table === 'categories'
                ? 'category_id'
                : table === 'products'
                  ? 'product_id'
                  : table === 'finishings'
                    ? 'finishing_id'
                    : 'id';
        const data = Object.entries(row).filter(([key]) => columns.has(key) && key !== identity);
        if (data.some(([key]) => !/^\w+$/.test(key))) throw Error('Invalid catalog column');
        const [result] = await this.db.query(
            `INSERT INTO \`${table}\`(${data.map(([key]) => '`' + key + '`').join(',')}) VALUES(${data.map(() => '?').join(',')})`,
            data.map(([, value]) =>
                value !== null &&
                typeof value === 'object' &&
                !(value instanceof Date) &&
                !Buffer.isBuffer(value)
                    ? JSON.stringify(value)
                    : value
            )
        );
        return result.insertId;
    }
    async component(store, name) {
        const [[old]] = await this.db.query(
            'SELECT id,name FROM production_components WHERE store_id=? AND UPPER(TRIM(name))=UPPER(?) LIMIT 1',
            [store, name]
        );
        return (
            old || {
                id: await this.insert('production_components', { store_id: store, name }),
                name,
            }
        );
    }
    async productFinishings(product, ids) {
        await this.db.query('UPDATE products SET finishing_ids=? WHERE product_id=?', [
            JSON.stringify(ids),
            product,
        ]);
    }
    async globalLink(table, id) {
        const spec = {
            products: ['product_id', 'global_product_id', 'global_products'],
            finishings: ['finishing_id', 'global_finishing_id', 'global_finishings'],
            product_variants: ['id', 'global_variant_id', 'global_product_variants'],
        }[table];
        if (!spec) throw Error('Invalid global link');
        const [key, column, master] = spec;
        return (
            await this.db.query(
                `SELECT t.${column} AS global_id FROM ${table} t JOIN ${master} g ON g.id=t.${column} WHERE t.${key}=?`,
                [id]
            )
        )[0][0];
    }
    async bundleItems(id) {
        return (
            await this.db.query(
                'SELECT * FROM product_bundle_items WHERE bundle_id=? ORDER BY id',
                [id]
            )
        )[0];
    }
    async link(table, column, id, value) {
        if (
            !['products', 'finishings', 'product_variants'].includes(table) ||
            !['global_product_id', 'global_finishing_id', 'global_variant_id'].includes(column)
        )
            throw Error('Invalid global link');
        await this.db.query(
            `UPDATE ${table} SET ${column}=? WHERE ${table === 'products' ? 'product_id' : table === 'finishings' ? 'finishing_id' : 'id'}=?`,
            [value, id]
        );
    }
}
module.exports = Catalog;
