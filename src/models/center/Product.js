const pool = require('../../config/db');
const Catalog = require('./Variant');
const BusinessError = require('../../utils/BusinessError');

const Product = {
    ...Catalog,

    async productCounts(store) {
        const variants = await Product.schemaFor().has('product_variants');
        return (
            await pool.query(
                `SELECT p.product_id,(SELECT COUNT(*) FROM order_items oi WHERE oi.store_id=? AND oi.product_id=p.product_id) AS order_item_count,${variants ? '(SELECT COUNT(*) FROM product_variants v WHERE v.store_id=? AND v.product_id=p.product_id)' : '0'} AS variant_count FROM products p WHERE p.store_id=?`,
                variants ? [store, store, store] : [store, store]
            )
        )[0];
    },

    async globalProducts(store, ids, schema = Product.schemaFor()) {
        if (
            !ids.length ||
            !(await schema.has('global_products')) ||
            !(await schema.has('products', 'global_product_id'))
        )
            return [];
        const failure = await schema.has('global_products', 'failed_price');
        return (
            await pool.query(
                `SELECT p.product_id,g.id AS global_product_id,g.name AS global_name,g.maklun_price AS reasonable_price,${failure ? 'g.failed_price' : '0'} AS failed_price FROM products p JOIN global_products g ON g.id=p.global_product_id WHERE p.store_id=? AND p.product_id IN (?)`,
                [store, ids]
            )
        )[0];
    },

    async searchIds(store, search, schema = Product.schemaFor()) {
        const words = search.trim().split(/\s+/u).filter(Boolean);
        if (!words.length) return null;
        const variants = await schema.has('product_variants');
        const pattern = words.map((word) => '%' + word + '%'),
            names = words.map(() => 'UPPER(p.name) LIKE UPPER(?)').join(' AND ');
        const matching = words
            .map(
                () =>
                    "(UPPER(p.name) LIKE UPPER(?) OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(v.options_json,'$.*'))) LIKE LOWER(?))"
            )
            .join(' AND ');
        return (
            await pool.query(
                `SELECT p.product_id FROM products p WHERE p.store_id=? AND ((${names})${variants ? ' OR EXISTS(SELECT 1 FROM product_variants v WHERE v.store_id=? AND v.product_id=p.product_id AND ' + matching + ')' : ''})`,
                [store, ...pattern, ...(variants ? [store, ...pattern.flatMap((p) => [p, p])] : [])]
            )
        )[0].map((p) => Number(p.product_id));
    },

    async finishingUsage(store) {
        return (
            await pool.query(
                "SELECT finishing,COUNT(*) AS item_count FROM order_items WHERE store_id=? AND finishing IS NOT NULL AND finishing NOT IN ('','-') GROUP BY finishing",
                [store]
            )
        )[0];
    },

    async history(id, administrator, schema = Product.schemaFor()) {
        if (!(await schema.has('product_creation_logs')))
            throw new BusinessError('Pencatatan produk belum disiapkan.');
        await pool.query(
            'INSERT INTO product_creation_logs(product_id,administrator_id) VALUES(?,?)',
            [id, administrator]
        );
    },

    async deleteEmpty(store, ids) {
        if (!ids.length) throw new BusinessError('Pilih produk terlebih dahulu.');
        for (const id of ids) await Product.find('products', store, id, true);
        const [result] = await pool.query(
            'DELETE p FROM products p WHERE p.store_id=? AND p.product_id IN (?) AND NOT EXISTS(SELECT 1 FROM order_items oi WHERE oi.product_id=p.product_id)',
            [store, ids]
        );
        return { deleted: result.affectedRows, skipped: ids.length - result.affectedRows };
    },

    async deleteCategory(store, id) {
        await Product.find('categories', store, id, true);
        const [result] = await pool.query(
            'DELETE c FROM categories c WHERE c.store_id=? AND c.category_id=? AND NOT EXISTS(SELECT 1 FROM products p WHERE p.category_id=c.category_id) AND NOT EXISTS(SELECT 1 FROM finishings f WHERE f.category_id=c.category_id)',
            [store, id]
        );
        if (!result.affectedRows)
            throw new BusinessError('Kategori masih memiliki produk atau finishing.');
    },

    async changeCategory(store, ids, category) {
        if (!ids.length) throw new BusinessError('Pilih produk terlebih dahulu.');
        await Product.find('categories', store, category, true);
        for (const id of ids) await Product.find('products', store, id, true);
        const [result] = await pool.query(
            'UPDATE products SET category_id=? WHERE store_id=? AND product_id IN (?)',
            [category, store, ids]
        );
        return result.affectedRows;
    },

    async migrationItems(store, ids, variant = 0) {
        const values = [store, ids];
        if (variant) values.push(variant);
        await pool.query(
            `SELECT DISTINCT o.order_id FROM orders o JOIN order_items oi ON oi.order_id=o.order_id AND oi.store_id=? WHERE o.store_id=? AND oi.product_id IN (?)${variant ? ' AND oi.product_variant_id=?' : ''} ORDER BY o.order_id FOR UPDATE`,
            variant ? [store, ...values] : [store, ...values]
        );
        return (
            await pool.query(
                `SELECT oi.*,COALESCE(d.diskon,0) AS migration_discount FROM order_items oi LEFT JOIN diskon_order_items d ON d.order_id=oi.order_id AND d.product_id=oi.product_id WHERE oi.store_id=? AND oi.product_id IN (?)${variant ? ' AND oi.product_variant_id=?' : ''} ORDER BY oi.order_id,oi.order_item_id FOR UPDATE`,
                values
            )
        )[0];
    },

    async updateItem(store, id, data, schema = Product.schemaFor()) {
        const columns = await schema.columns('order_items'),
            fields = Object.keys(data);
        if (fields.some((f) => !columns.has(f) || !/^\w+$/.test(f)))
            throw Error('Invalid migration column');
        await pool.query(
            `UPDATE order_items SET ${fields.map((f) => f + '=?').join(',')} WHERE store_id=? AND order_item_id=?`,
            [...Object.values(data), store, id]
        );
    },

    async matching(table, store, data) {
        const key = Product.key(table),
            columns = await Product.schemaFor().columns(table),
            fields = Object.keys(data);
        if (fields.some((f) => !columns.has(f) || !/^\w+$/.test(f)))
            throw Error('Invalid matching column');
        const [rows] = await pool.query(
            `SELECT * FROM ${table} WHERE store_id=? AND ${fields.map((f) => (f === 'name' ? 'LOWER(TRIM(name))=LOWER(TRIM(?))' : f + ' <=> ?')).join(' AND ')} ORDER BY ${key} FOR UPDATE`,
            [store, ...Object.values(data)]
        );
        if (rows.length > 1) throw new BusinessError('Nama atau aturan duplikat di cabang tujuan.');
        return rows[0];
    },

    async copyGlobal(table, source, target, schema = Product.schemaFor()) {
        const spec = {
            products: ['global_product_id', 'global_products'],
            finishings: ['global_finishing_id', 'global_finishings'],
            product_variants: ['global_variant_id', 'global_product_variants'],
        }[table];
        if (!spec) return;
        const [column, master] = spec;
        if (!(await schema.has(table, column)) || !(await schema.has(master))) return;
        const link = await Product.globalLink(table, source);
        if (link) await Product.link(table, column, target, link.global_id);
    },

    async rowsByProduct(table, store, product, variant = null) {
        Product.key(table);
        return (
            await pool.query(
                `SELECT * FROM ${table} WHERE store_id=? AND product_id=?${variant !== null ? ' AND product_variant_id=?' : ''}`,
                [store, product, ...(variant !== null ? [variant] : [])]
            )
        )[0];
    },
};

module.exports = Product;
