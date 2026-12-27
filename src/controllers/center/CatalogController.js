const Model = require('../../models/center/Catalog');
const Stores = require('../../models/center/Store');
const Variant = require('../ProductVariantController');
const Finishings = require('../../models/ProductFinishing');
const { tracksStock } = require('../../utils/productStock');
const { dateTime } = require('../../utils/orderValues');
const BusinessError = require('../../utils/BusinessError');

const CatalogController = {
    async copy(db, source, target, administrator) {
        const model = Model,
            stores = Stores,
            schema = Model.schemaFor();
        for (const id of [source, target].sort((a, b) => a - b))
            await stores.authorize(id, administrator, true);
        const maps = {
                categories: new Map(),
                products: new Map(),
                finishings: new Map(),
                variants: new Map(),
                laser: new Map(),
            },
            counts = {};
        const mapped = (map, value, label) => {
            if (!map.has(Number(value)))
                throw new BusinessError(
                    `Relasi ${label} #${value} di toko sumber tidak valid. Impor dibatalkan.`
                );
            return map.get(Number(value));
        };
        for (const table of ['categories', 'products', 'finishings'])
            if ((await model.rows(table, target, schema)).length)
                throw new BusinessError(
                    'Toko tujuan sudah memiliki kategori, produk, atau finishing. Impor dibatalkan agar tidak duplikat.'
                );
        for (const table of ['categories', 'products', 'finishings']) {
            const rows = await model.rows(table, source, schema);
            counts[table] = rows.length;
            for (const row of rows) {
                const data =
                    table === 'categories'
                        ? { name: row.name, store_id: target }
                        : Object.fromEntries(
                              ['unit_type', 'name', 'price', 'stock'].map((key) => [key, row[key]])
                          );
                data.store_id = target;
                if (table !== 'categories') {
                    data.category_id =
                        row.category_id == null
                            ? null
                            : mapped(maps.categories, row.category_id, 'kategori');
                    if (await schema.has(table, 'track_stock'))
                        data.track_stock = Number(tracksStock(row));
                }
                for (const key of ['created_at', 'updated_at'])
                    if (await schema.has(table, key)) data[key] = dateTime();
                const id = await model.insert(table, data, schema),
                    old = Number(
                        row[
                            table === 'categories'
                                ? 'category_id'
                                : table === 'products'
                                  ? 'product_id'
                                  : 'finishing_id'
                        ]
                    );
                maps[table].set(old, id);
            }
        }
        const finishing = Finishings;
        if (await schema.has('products', 'finishing_ids'))
            for (const [old, id] of maps.products) {
                const rows = await finishing.getByProduct(source, old, schema);
                await model.productFinishings(
                    id,
                    rows.map((row) => mapped(maps.finishings, row.finishing_id, 'finishing produk'))
                );
            }
        const variant = Variant.create(db, schema),
            recipes = new Map();
        for (const table of [
            'product_variants',
            'product_package',
            'product_price_tiers',
            'product_variant_price_tiers',
            'product_laser_conversion',
        ]) {
            if (!(await schema.has(table))) continue;
            if ((await model.rows(table, target, schema)).length)
                throw new BusinessError(
                    'Toko tujuan masih memiliki pengaturan produk. Impor dibatalkan agar tidak duplikat.'
                );
            const rows = await model.rows(table, source, schema);
            counts[table === 'product_package' ? 'product_finishing_prices' : table] = rows.length;
            for (const row of rows) {
                const data = {
                    ...row,
                    store_id: target,
                    product_id: mapped(maps.products, row.product_id, 'produk'),
                };
                delete data.id;
                for (const key of ['created_at', 'updated_at'])
                    if (Object.hasOwn(data, key)) data[key] = dateTime();
                if (data.finishing_id != null)
                    data.finishing_id = mapped(maps.finishings, data.finishing_id, 'finishing');
                if (data.product_variant_id != null)
                    data.product_variant_id = mapped(
                        maps.variants,
                        data.product_variant_id,
                        'varian'
                    );
                if (data.laser_product_id != null)
                    data.laser_product_id = mapped(
                        maps.products,
                        data.laser_product_id,
                        'bahan print laser'
                    );
                if (data.finishing_ids != null) {
                    const ids = String(data.finishing_ids)
                        .split(',')
                        .filter((id) => id.trim() && id.trim() !== '-')
                        .map((id) => mapped(maps.finishings, id, 'finishing konversi'));
                    data.finishing_ids = [...new Set(ids)].sort((a, b) => a - b).join(',');
                }
                const id = await model.insert(table, data, schema);
                if (table === 'product_laser_conversion') maps.laser.set(Number(row.id), id);
                if (table !== 'product_variants') continue;
                maps.variants.set(Number(row.id), id);
                if (!recipes.has(Number(row.product_id)))
                    recipes.set(
                        Number(row.product_id),
                        await variant.getByProduct(source, row.product_id)
                    );
                const recipe = recipes
                    .get(Number(row.product_id))
                    .find((item) => Number(item.id) === Number(row.id));
                if (!recipe) throw new BusinessError('Resep varian sumber tidak ditemukan.');
                const combined = new Map();
                for (const component of recipe.components) {
                    const master =
                        (await schema.has('production_components')) &&
                        (await schema.has('product_variant_components', 'component_id'))
                            ? await model.component(target, component.name, schema)
                            : null;
                    const key = master ? 'id:' + master.id : 'name:' + component.name;
                    const item = combined.get(key) || {
                        variant_id: id,
                        name: master?.name ?? component.name,
                        quantity: 0,
                        ...(master ? { component_id: master.id } : {}),
                    };
                    item.quantity = Number((item.quantity + Number(component.quantity)).toFixed(4));
                    combined.set(key, item);
                }
                for (const item of combined.values())
                    await model.insert('product_variant_components', item, schema);
            }
        }
        for (const [table, map, column, masterTable] of [
            ['products', maps.products, 'global_product_id', 'global_products'],
            ['finishings', maps.finishings, 'global_finishing_id', 'global_finishings'],
            ['product_variants', maps.variants, 'global_variant_id', 'global_product_variants'],
        ]) {
            if (!(await schema.has(table, column)) || !(await schema.has(masterTable))) continue;
            for (const [old, id] of map) {
                const row = await model.globalLink(table, old);
                if (row) await model.link(table, column, id, row.global_id);
            }
        }
        if ((await schema.has('product_bundles')) && (await schema.has('product_bundle_items'))) {
            if ((await model.rows('product_bundles', target, schema)).length)
                throw new BusinessError('Toko tujuan masih memiliki paket gabungan.');
            for (const row of await model.rows('product_bundles', source, schema)) {
                const data = {
                    ...row,
                    store_id: target,
                    product_id: mapped(maps.products, row.product_id, 'produk paket'),
                };
                delete data.id;
                const id = await model.insert('product_bundles', data, schema);
                const items = await model.bundleItems(row.id);
                for (const item of items) {
                    const data = {
                        ...item,
                        bundle_id: id,
                        product_id: mapped(maps.products, item.product_id, 'isi paket'),
                    };
                    delete data.id;
                    if (Number(item.product_variant_id))
                        data.product_variant_id = mapped(
                            maps.variants,
                            item.product_variant_id,
                            'varian isi paket'
                        );
                    if (Number(item.laser_conversion_id))
                        data.laser_conversion_id = mapped(
                            maps.laser,
                            item.laser_conversion_id,
                            'konversi isi paket'
                        );
                    await model.insert('product_bundle_items', data, schema);
                }
                counts.product_bundles = (counts.product_bundles || 0) + 1;
            }
        }
        if (await schema.has('production_components'))
            counts.production_components = (
                await model.rows('production_components', target, schema)
            ).length;
        return counts;
    },
};

module.exports = CatalogController;
