const pool = require('../../config/db');
const Product = require('./Product');
const BusinessError = require('../../utils/BusinessError');

const GlobalCatalog = {
    schemaFor: Product.schemaFor,

    create(kind) {
        if (!['products', 'finishings'].includes(kind)) throw Error('Invalid global catalog');
        return {
            ...Product,
            ...GlobalCatalog,
            kind,
            table: kind === 'products' ? 'global_products' : 'global_finishings',
            linkColumn: kind === 'products' ? 'global_product_id' : 'global_finishing_id',
            localKey: kind === 'products' ? 'product_id' : 'finishing_id',
        };
    },

    async ready(schema = GlobalCatalog.schemaFor()) {
        return (
            (await schema.has(this.table)) &&
            (await schema.has(this.kind, this.linkColumn)) &&
            (this.kind === 'finishings' ||
                ((await schema.has('global_product_variants')) &&
                    (await schema.has('product_variants', 'global_variant_id'))))
        );
    },

    async all(lock = false) {
        return (
            await pool.query(
                `SELECT * FROM ${this.table} ORDER BY category,name,id${lock ? ' FOR UPDATE' : ''}`
            )
        )[0];
    },

    async stores(lock = false) {
        return (
            await pool.query(
                'SELECT store_id,name FROM stores ORDER BY ' +
                    (lock ? 'store_id FOR UPDATE' : 'name,store_id')
            )
        )[0];
    },

    async locals(store, lock = false) {
        const p = this.kind === 'products' ? 'p' : 'f';
        return (
            await pool.query(
                `SELECT ${p}.*,COALESCE(c.name,'') AS category FROM ${this.kind} ${p} LEFT JOIN categories c ON c.category_id=${p}.category_id AND c.store_id=? WHERE ${p}.store_id=? ORDER BY ${this.kind === 'products' ? 'c.name,p.name,p.product_id' : 'f.finishing_id'}${lock ? ' FOR UPDATE' : ''}`,
                [store, store]
            )
        )[0];
    },

    async variants(global = 0, lock = false) {
        return (
            await pool.query(
                'SELECT * FROM global_product_variants WHERE (?=0 OR global_product_id=?) ORDER BY id' +
                    (lock ? ' FOR UPDATE' : ''),
                [global, global]
            )
        )[0];
    },

    async localVariants(store, product = 0, lock = false) {
        return (
            await pool.query(
                'SELECT id,store_id,product_id,options_json,global_variant_id,price FROM product_variants WHERE store_id=? AND (?=0 OR product_id=?) ORDER BY id' +
                    (lock ? ' FOR UPDATE' : ''),
                [store, product, product]
            )
        )[0];
    },

    async saveMaster(id, data, schema = GlobalCatalog.schemaFor()) {
        const fields = Object.keys(data),
            allowed = [
                'name',
                'category',
                'unit_type',
                'maklun_price',
                'failed_price',
                'track_stock',
            ],
            columns = await schema.columns(this.table);
        if (fields.some((f) => !allowed.includes(f) || !columns.has(f)))
            throw new BusinessError('Skema kolom master belum tersedia.');
        if (id) {
            await pool.query(
                `UPDATE ${this.table} SET ${fields.map((f) => '`' + f + '`=?').join(',')} WHERE id=?`,
                [...Object.values(data), id]
            );
            return id;
        }
        const [result] = await pool.query(
            `INSERT INTO ${this.table}(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`,
            Object.values(data)
        );
        return result.insertId;
    },

    async saveGlobalVariant(id, global, data, schema = GlobalCatalog.schemaFor()) {
        const fields = Object.keys(data),
            columns = await schema.columns('global_product_variants');
        if (
            fields.some(
                (f) =>
                    !['options_json', 'combination_key', 'maklun_price', 'failed_price'].includes(
                        f
                    ) || !columns.has(f)
            )
        )
            throw new BusinessError('Skema harga varian global belum tersedia.');
        if (id) {
            await pool.query(
                `UPDATE global_product_variants SET ${fields.map((f) => '`' + f + '`=?').join(',')} WHERE id=? AND global_product_id=?`,
                [...Object.values(data), id, global]
            );
            return id;
        }
        const [result] = await pool.query(
            `INSERT INTO global_product_variants(global_product_id,${fields.join(',')}) VALUES(?,${fields.map(() => '?').join(',')})`,
            [global, ...Object.values(data)]
        );
        return result.insertId;
    },

    async linked(id, lock = false) {
        return (
            await pool.query(
                `SELECT * FROM ${this.kind} WHERE ${this.linkColumn}=? ORDER BY store_id,${this.localKey}${lock ? ' FOR UPDATE' : ''}`,
                [id]
            )
        )[0];
    },

    async linkLocal(store, id, global) {
        if (this.kind === 'products')
            await pool.query(
                'UPDATE product_variants SET global_variant_id=NULL WHERE store_id=? AND product_id=? AND EXISTS(SELECT 1 FROM products p WHERE p.product_id=? AND p.store_id=? AND NOT(p.global_product_id <=> ?))',
                [store, id, id, store, global]
            );
        await pool.query(
            `UPDATE ${this.kind} SET ${this.linkColumn}=? WHERE store_id=? AND ${this.localKey}=?`,
            [global, store, id]
        );
    },

    async linkVariant(store, product, id, global) {
        await pool.query(
            'UPDATE product_variants SET global_variant_id=? WHERE store_id=? AND product_id=? AND id=?',
            [global, store, product, id]
        );
    },

    async saleVariants(global, ids = null, lock = false) {
        return (
            await pool.query(
                `SELECT v.* FROM product_variants v JOIN products p ON p.product_id=v.product_id AND p.store_id=v.store_id JOIN global_product_variants g ON g.id=v.global_variant_id AND g.global_product_id=p.global_product_id WHERE p.global_product_id=?${ids ? ' AND v.global_variant_id IN (?)' : ''} ORDER BY v.store_id,v.product_id,v.id${lock ? ' FOR UPDATE' : ''}`,
                ids ? [global, ids] : [global]
            )
        )[0];
    },

    async summary(ids) {
        if (!ids.length) return [];
        if (this.kind === 'finishings')
            return (
                await pool.query(
                    'SELECT global_finishing_id AS id,COUNT(*) AS finishings,COUNT(DISTINCT store_id) AS stores FROM finishings WHERE global_finishing_id IN (?) GROUP BY global_finishing_id',
                    [ids]
                )
            )[0];
        return (
            await pool.query(
                'SELECT g.id,(SELECT COUNT(*) FROM global_product_variants v WHERE v.global_product_id=g.id) AS variants,(SELECT COUNT(*) FROM products p WHERE p.global_product_id=g.id) AS products,(SELECT COUNT(DISTINCT store_id) FROM products p WHERE p.global_product_id=g.id) AS stores FROM global_products g WHERE g.id IN (?)',
                [ids]
            )
        )[0];
    },

    async recipes(global, masters) {
        return (
            await pool.query(
                `SELECT v.id AS variant_id,v.global_variant_id,${masters ? 'COALESCE(m.name,c.name)' : 'c.name'} AS name,c.quantity FROM product_variants v JOIN products p ON p.product_id=v.product_id AND p.store_id=v.store_id JOIN global_product_variants g ON g.id=v.global_variant_id AND g.global_product_id=p.global_product_id JOIN product_variant_components c ON c.variant_id=v.id ${masters ? 'LEFT JOIN production_components m ON m.id=c.component_id AND m.store_id=v.store_id' : ''} WHERE p.global_product_id=? ORDER BY (v.store_id=5) DESC,(v.store_id=25) DESC,v.store_id,v.id,c.id`,
                [global]
            )
        )[0];
    },

    async restricted(schema = GlobalCatalog.schemaFor()) {
        const ids = new Set();
        for (const table of ['product_package', 'product_laser_conversion', 'product_bundles'])
            if (await schema.has(table))
                for (const row of (await pool.query(`SELECT DISTINCT product_id FROM ${table}`))[0])
                    ids.add(Number(row.product_id));
        return ids;
    },
};

module.exports = GlobalCatalog;
