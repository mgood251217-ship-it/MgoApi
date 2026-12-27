const Input = require('../../requests/center/GlobalCatalogRequest');
const Service = require('./GlobalCatalogService');
const Components = require('../../models/ProductionComponent');
const { tracksStock } = require('../../utils/productStock');
const Variant = require('./GlobalVariantController');
const BusinessError = require('../../utils/BusinessError');
async function prepare(model, global, input, db) {
    const available = await model.variants(global, false),
        ids = Input.ids(input.provide_variant_ids ?? []),
        prices = Input.map(input.provide_variant_prices),
        recipes = Input.map(input.provide_recipes),
        result = new Map();
    if (available.length && !ids.length)
        throw new BusinessError('Pilih minimal satu varian dan isi harga jualnya.');
    for (const id of ids) {
        const row = available.find((v) => Number(v.id) === id);
        if (!row) throw new BusinessError('Varian tidak sesuai dengan master produk.');
        const source = Input.parseOptions(row.options_json),
            selected = Variant.formOptions(
                Object.keys(source),
                Object.values(source).map((value) => String(value))
            ),
            price = Input.decimal(prices[id], 2, 9999999999999.99, true),
            rows = recipes[id] ?? [],
            components = new Map();
        if (!Array.isArray(rows) || rows.length > 100)
            throw new BusinessError('Daftar nama meteran tidak valid.');
        for (const component of rows) {
            if (!component || typeof component !== 'object')
                throw new BusinessError('Komponen tidak valid.');
            if (component.name === '' && String(component.quantity ?? '') === '') continue;
            const name = Input.name(component.name, 150, true),
                quantity = Number(Input.decimal(component.quantity, 4, 1000000, true)),
                total = Math.round(((components.get(name) || 0) + quantity) * 10000) / 10000;
            if (total > 1000000) throw new BusinessError('Jumlah meteran terlalu besar.');
            components.set(name, total);
        }
        result.set(id, { options: selected, price, components });
    }
    return result;
}

const GlobalProductProvisionController = {
    async provide(model, global, stores, input, administrator, db, schema) {
        const price = Input.price(input.provide_price);
        if (Object.hasOwn(input, 'target_store_ids')) {
            const ids = Input.ids(input.target_store_ids),
                allowed = new Set(stores.map((store) => Number(store.store_id)));
            if (!ids.length || ids.some((id) => !allowed.has(id)))
                throw new BusinessError('Cabang tujuan tidak valid.');
            stores = stores.filter((store) => ids.includes(Number(store.store_id)));
        }
        if (!Input.fold(global.category))
            throw new BusinessError('Isi kategori master produk terlebih dahulu.');
        if (
            !(await schema.has('global_products', 'track_stock')) ||
            !(await schema.has('products', 'track_stock'))
        )
            throw new BusinessError('Pengaturan kelola stok belum tersedia.');
        const variants = await prepare(model, Number(global.id), input, db),
            masters = await Components.isAvailable(schema),
            restricted = variants.size ? await model.restricted(schema) : new Set(),
            cache = new Set(),
            issues = [],
            counts = { created: 0, connected: 0, added: 0, linked: 0, skipped: 0 };
        const skip = (store, message) => {
            counts.skipped++;
            if (issues.length < 5) issues.push(store.name + ': ' + message);
        };
        for (const store of stores) {
            const sid = Number(store.store_id),
                locals = await model.locals(sid, true);
            let matches = locals.filter((p) => Number(p.global_product_id) === Number(global.id));
            if (!matches.length)
                matches = locals.filter(
                    (p) =>
                        Input.fold(p.name) === Input.fold(global.name) &&
                        Input.fold(p.category) === Input.fold(global.category)
                );
            if (
                matches.length > 1 ||
                (matches.length &&
                    (Input.unit(matches[0].unit_type) !== Input.unit(global.unit_type) ||
                        (Number(matches[0].global_product_id) &&
                            Number(matches[0].global_product_id) !== Number(global.id))))
            ) {
                skip(store, 'produk ganda, satuan berbeda, atau master lain');
                continue;
            }
            let product = Number(matches[0]?.product_id || 0),
                current = product ? await model.localVariants(sid, product, true) : [];
            if (product && variants.size && restricted.has(product)) {
                skip(store, 'produk memakai paket atau konversi laser');
                continue;
            }
            const groups = current.length
                    ? Object.keys(Input.parseOptions(current[0].options_json))
                    : [],
                names = groups.map(Input.fold).sort();
            if (
                groups.length &&
                [...variants.values()].some(
                    (v) => JSON.stringify(Object.keys(v.options).sort()) !== JSON.stringify(names)
                )
            ) {
                skip(store, 'jenis pilihan varian berbeda');
                continue;
            }
            if (!product) {
                const categoryMatches = (
                    await model.catalogByCategory('categories', sid, 0)
                ).filter((c) => Input.fold(c.name) === Input.fold(global.category));
                if (categoryMatches.length > 1) {
                    skip(store, 'kategori ganda');
                    continue;
                }
                const category =
                    categoryMatches[0]?.category_id ||
                    (await Service.category(model, sid, Input.fold(global.category), schema));
                product = await model.insert(
                    'products',
                    {
                        store_id: sid,
                        category_id: category,
                        name: global.name,
                        unit_type: Input.unit(global.unit_type),
                        price,
                        stock: 0,
                        global_product_id: global.id,
                        track_stock: Number(tracksStock(global)),
                    },
                    schema
                );
                if (await schema.has('product_creation_logs'))
                    await model.history(product, administrator, schema);
                counts.created++;
                cache.add(sid);
            } else {
                if (!Number(matches[0].global_product_id)) {
                    await model.linkLocal(sid, product, global.id);
                    counts.connected++;
                    current = current.map((v) => ({ ...v, global_variant_id: null }));
                }
                await model.update('products', product, { price }, schema);
                cache.add(sid);
            }
            for (const [id, variant] of variants) {
                if (current.some((v) => Number(v.global_variant_id) === id)) continue;
                const key = Input.variantKey(variant.options),
                    existing = current.filter((v) => Input.variantKey(v.options_json) === key);
                if (
                    existing.length > 1 ||
                    (existing.length && Number(existing[0].global_variant_id))
                ) {
                    skip(store, 'varian ganda atau master lain');
                    continue;
                }
                if (existing.length) {
                    await model.linkVariant(sid, product, existing[0].id, id);
                    counts.linked++;
                    existing[0].global_variant_id = id;
                } else {
                    let options = variant.options;
                    if (groups.length)
                        options = Object.fromEntries(
                            groups.map((name) => {
                                let value = variant.options[Input.fold(name)];
                                for (const row of current)
                                    for (const [key, old] of Object.entries(
                                        Input.parseOptions(row.options_json)
                                    ))
                                        if (
                                            Input.fold(key) === Input.fold(name) &&
                                            Input.fold(String(old)) === value
                                        ) {
                                            value = old;
                                            break;
                                        }
                                return [name, value];
                            })
                        );
                    const next = await model.saveOptions(sid, product, 0, options, variant.price);
                    await model.linkVariant(sid, product, next, id);
                    const recipe = [];
                    for (const [name, quantity] of variant.components) {
                        const master = masters ? await model.component(sid, name, schema) : null;
                        recipe.push({
                            name: master?.name || name,
                            quantity,
                            ...(master ? { component_id: master.id } : {}),
                        });
                    }
                    await model.replaceComponents(next, recipe, schema);
                    current.push({
                        id: next,
                        options_json: Input.json(options),
                        global_variant_id: id,
                    });
                    counts.added++;
                }
                cache.add(sid);
            }
        }
        return { counts, issues, stores: [...cache] };
    },
};

module.exports = GlobalProductProvisionController;
