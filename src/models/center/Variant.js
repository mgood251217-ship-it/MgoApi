const pool = require('../../config/db');
const CatalogSettings = require('./CatalogSettings');

const Variant = {
    ...CatalogSettings,

    async saveOptions(store, product, id, options, price) {
        const json = JSON.stringify(options).replace(/\//g, '\\/'),
            key = JSON.stringify(Object.values(options)).replace(/\//g, '\\/');
        if (id) {
            await pool.query(
                'UPDATE product_variants SET options_json=?,combination_key=SHA2(LOWER(?),256),price=? WHERE store_id=? AND product_id=? AND id=?',
                [json, key, price, store, product, id]
            );
            return id;
        }
        const [result] = await pool.query(
            'INSERT INTO product_variants(store_id,product_id,options_json,combination_key,price) VALUES(?,?,?,SHA2(LOWER(?),256),?)',
            [store, product, json, key, price]
        );
        return result.insertId;
    },

    async replaceComponents(id, components, schema = Variant.schemaFor()) {
        await pool.query('DELETE FROM product_variant_components WHERE variant_id=?', [id]);
        for (const component of components)
            await Variant.insert(
                'product_variant_components',
                { variant_id: id, ...component },
                schema
            );
    },

    async deleteVariant(store, product, id, schema = Variant.schemaFor()) {
        if (await schema.has('product_variant_price_tiers'))
            await pool.query(
                'DELETE FROM product_variant_price_tiers WHERE store_id=? AND product_id=? AND product_variant_id=?',
                [store, product, id]
            );
        await Variant.replaceComponents(id, [], schema);
        await Variant.remove('product_variants', store, id);
    },

    async temporaryKeys(store, product) {
        await pool.query(
            "UPDATE product_variants SET combination_key=SHA2(CONCAT('configure:',UUID(),':',id),256) WHERE store_id=? AND product_id=?",
            [store, product]
        );
    },

    async componentByName(store, name) {
        return (
            await pool.query(
                'SELECT id,name FROM production_components WHERE store_id=? AND UPPER(TRIM(name))=UPPER(?) LIMIT 1',
                [store, name]
            )
        )[0][0];
    },

    async mergeComponent(store, source, target) {
        await pool.query(
            'UPDATE product_variant_components c JOIN product_variants v ON v.id=c.variant_id SET c.component_id=? WHERE v.store_id=? AND c.component_id=?',
            [target, store, source]
        );
    },

    async rewriteSnapshots(store, replace, product = 0, schema = Variant.schemaFor()) {
        for (const table of ['order_items', 'deleted_order_items', 'failure']) {
            const columns = await schema.columns(table),
                fields = ['product_variant_data', 'tier_price_data'].filter((f) => columns.has(f));
            if (!columns.has('store_id') || !fields.length) continue;
            let keys = [...columns].filter(([, key]) => key === 'PRI').map(([key]) => key);
            if (!keys.length)
                keys = ['order_item_id', 'failure_id', 'id']
                    .filter((key) => columns.has(key))
                    .slice(0, 1);
            if (!keys.length) throw Error('Identitas baris tidak ditemukan: ' + table);
            const params = [store],
                where = product && columns.has('product_id') ? ' AND product_id=?' : '';
            if (where) params.push(product);
            const [rows] = await pool.query(
                `SELECT * FROM ${table} WHERE store_id=?${where} AND (${fields.map((f) => f + " LIKE '%components%'").join(' OR ')}) FOR UPDATE`,
                params
            );
            for (const row of rows)
                for (const field of fields) {
                    if (!row[field]) continue;
                    const data =
                            typeof row[field] === 'string' ? JSON.parse(row[field]) : row[field],
                        before = JSON.stringify(data);
                    replace(data, row);
                    const json = JSON.stringify(data);
                    if (json === before) continue;
                    await pool.query(
                        `UPDATE ${table} SET ${field}=? WHERE store_id=? AND ${keys.map((k) => '`' + k + '` <=> ?').join(' AND ')}`,
                        [json, store, ...keys.map((k) => row[k])]
                    );
                }
        }
    },
};

module.exports = Variant;
