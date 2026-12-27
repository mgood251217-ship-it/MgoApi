const db = require('../../config/db');
const BusinessError = require('../../utils/BusinessError');
const Catalog = require('./Catalog');

const keys = {
    categories: 'category_id',
    products: 'product_id',
    finishings: 'finishing_id',
    product_variants: 'id',
    production_components: 'id',
    product_package: 'id',
    product_laser_conversion: 'id',
    product_bundles: 'id',
    product_bundle_items: 'id',
    product_variant_components: 'id',
    product_variant_price_tiers: 'id',
    product_price_tiers: 'id',
};

const CatalogSettings = {
    ...Catalog,

    key(table) {
        if (!keys[table]) throw Error('Invalid catalog table');
        return keys[table];
    },

    async find(table, store, id, required = true, connection = db) {
        const key = CatalogSettings.key(table);
        const [[row]] = await connection.query(
            `SELECT * FROM ${table} WHERE store_id=? AND ${key}=? FOR UPDATE`,
            [store, id]
        );
        if (!row && required) throw new BusinessError('Data tidak ditemukan pada toko ini.');
        return row;
    },

    async update(table, id, data, connection = db, schema = CatalogSettings.schemaFor(connection)) {
        const key = CatalogSettings.key(table),
            columns = await schema.columns(table);
        const fields = Object.keys(data).filter(
            (k) => columns.has(k) && k !== key && k !== 'store_id'
        );
        if (fields.some((k) => !/^\w+$/.test(k))) throw Error('Invalid catalog field');
        if (!fields.length) return;
        await connection.query(
            `UPDATE ${table} SET ${fields.map((k) => '`' + k + '`=?').join(',')}${columns.has('updated_at') ? ',updated_at=NOW()' : ''} WHERE ${key}=?`,
            [...fields.map((k) => data[k]), id]
        );
    },

    async remove(table, store, id, connection = db) {
        await connection.query(
            `DELETE FROM ${table} WHERE store_id=? AND ${CatalogSettings.key(table)}=?`,
            [store, id]
        );
    },

    async catalogByCategory(table, store, category = 0, connection = db) {
        if (!['products', 'finishings', 'categories'].includes(table))
            throw Error('Invalid catalog lookup');
        const key = CatalogSettings.key(table);
        return (
            await connection.query(
                `SELECT * FROM ${table} WHERE store_id=?${category ? ' AND category_id=?' : ''} ORDER BY name,${key}`,
                category ? [store, category] : [store]
            )
        )[0];
    },

    async lookupProduct(store, id, connection = db) {
        const [[row]] = await connection.query(
            'SELECT product_id,category_id FROM products WHERE store_id=? AND product_id=?',
            [store, id]
        );
        if (!row) throw new BusinessError('Produk tidak tersedia pada toko ini.');
        return row;
    },

    async lookupCategory(store, id, connection = db) {
        const [[row]] = await connection.query(
            'SELECT category_id FROM categories WHERE store_id=? AND category_id=?',
            [store, id]
        );
        if (!row) throw new BusinessError('Kategori tidak tersedia pada toko ini.');
    },

    async products(store, connection = db) {
        return (
            await connection.query(
                'SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=? WHERE p.store_id=? ORDER BY c.name,p.name,p.product_id',
                [store, store]
            )
        )[0];
    },

    async finishings(store, connection = db) {
        return (
            await connection.query(
                'SELECT f.*,c.name AS category FROM finishings f LEFT JOIN categories c ON c.category_id=f.category_id AND c.store_id=? WHERE f.store_id=? ORDER BY f.name,f.finishing_id',
                [store, store]
            )
        )[0];
    },

    async categories(store, connection = db) {
        return (
            await connection.query(
                'SELECT c.*,(SELECT COUNT(*) FROM products p WHERE p.category_id=c.category_id AND p.store_id=?) AS product_count,(SELECT COUNT(*) FROM finishings f WHERE f.category_id=c.category_id AND f.store_id=?) AS finishing_count FROM categories c WHERE c.store_id=? ORDER BY c.name,c.category_id',
                [store, store, store]
            )
        )[0];
    },

    async usage(store, column, connection = db, schema = CatalogSettings.schemaFor(connection)) {
        if (!['product_variant_id', 'product_finishing_price_id', 'product_id'].includes(column))
            throw Error('Invalid usage field');
        if (!(await schema.has('order_items', column))) return [];
        return (
            await connection.query(
                `SELECT product_id,${column === 'product_id' ? 'product_id AS id' : column + ' AS id'},COUNT(*) AS item_count FROM order_items WHERE store_id=? GROUP BY product_id,${column}`,
                [store]
            )
        )[0];
    },

    async duplicate(
        table,
        store,
        data,
        except = 0,
        connection = db,
        schema = CatalogSettings.schemaFor(connection)
    ) {
        const key = CatalogSettings.key(table),
            columns = await schema.columns(table),
            fields = Object.keys(data);
        if (fields.some((k) => !/^\w+$/.test(k) || !columns.has(k)))
            throw Error('Invalid catalog field');
        const [[row]] = await connection.query(
            `SELECT ${key} FROM ${table} WHERE store_id=? AND ${key}<>? AND ${fields.map((k) => '`' + k + '` <=> ?').join(' AND ')} LIMIT 1`,
            [store, except, ...Object.values(data)]
        );
        if (row) throw new BusinessError('Pilihan atau kombinasi yang sama sudah ada.');
    },

    async bundleItemsDelete(id, connection = db) {
        await connection.query('DELETE FROM product_bundle_items WHERE bundle_id=?', [id]);
    },
};

module.exports = CatalogSettings;
