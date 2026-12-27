const crypto = require('node:crypto');
const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
const Model = require('../../models/center/Variant');
const Core = require('../ProductVariantController');
const Components = require('./ComponentController');
const Prices = require('../ProductFinishingPriceController');
const Laser = require('../ProductLaserConversionController');
const BusinessError = require('../../utils/BusinessError');
const json = (value) => JSON.stringify(value).replace(/\//g, '\\/');

async function configure(model, store, product, current, input, db) {
    if (!current.length || input.options_version !== version(current))
        throw new BusinessError('Jenis atau daftar varian sudah berubah. Muat ulang halaman.');
    const originals = input.group_original,
        names = input.option_name,
        defaults = input.option_value;
    if (
        !Array.isArray(originals) ||
        !Array.isArray(names) ||
        !Array.isArray(defaults) ||
        originals.length !== names.length ||
        defaults.length !== names.length
    )
        throw new BusinessError('Daftar jenis varian tidak valid.');
    const oldNames = Object.keys(current[0].options),
        seen = new Set();
    for (let i = 0; i < originals.length; i++) {
        const old = Input.text(originals[i]);
        if (old && (!oldNames.includes(old) || seen.has(old)))
            throw new BusinessError('Jenis varian asal tidak valid.');
        if (old) seen.add(old);
    }
    const updates = current.map((v) => ({
        variant: v,
        options: options(
            names,
            originals.map((old, i) => {
                if (old && !Object.hasOwn(v.options, old))
                    throw new BusinessError('Jenis varian tidak seragam.');
                return old ? v.options[old] : defaults[i];
            })
        ),
    }));
    const combinations = updates.map((u) => json(Object.values(u.options)).toLowerCase());
    if (new Set(combinations).size !== combinations.length)
        throw new BusinessError('Perubahan membuat kombinasi varian menjadi sama.');
    for (const v of current)
        for (const c of v.components)
            if (c.component_id)
                await Components.link(model, store, product, v, c.name, c.component_id, true, db);
    await model.temporaryKeys(store, product);
    for (const u of updates)
        await model.saveOptions(store, product, u.variant.id, u.options, u.variant.price);
}

const VariantController = {
    async index(req, res, next) {
        return CatalogContext.read(async ({ req, db, model, schema, stores, store }) => {
            const core = Core.create(db, schema),
                ready = (await core.isAvailable()) && (await schema.has('product_price_tiers'));
            const all = store ? await model.products(store) : [],
                selected = Input.id(req.query.product_id || 0, 'Produk tidak valid.', 0);
            const category = Input.id(
                req.query.category_id ??
                    all.find((p) => Number(p.product_id) === selected)?.category_id ??
                    0,
                'Kategori tidak valid.',
                0
            );
            const products = all.filter((p) => !category || Number(p.category_id) === category),
                product = products.find((p) => Number(p.product_id) === selected) || null;
            const variants = product && ready ? await core.getByProduct(store, selected) : [],
                counts = store ? await model.usage(store, 'product_variant_id', schema) : [];
            for (const variant of variants)
                variant.order_item_count = Number(
                    counts.find((c) => Number(c.id) === Number(variant.id))?.item_count || 0
                );
            const optionChoices = {
                KUALITAS: ['PREMIUM', 'MEDIUM'],
                PILIHAN: ['SETELAN', 'ATASAN', 'CELANA'],
                UKURAN: [],
                BAHAN: [],
                WARNA: [],
            };
            if (store && ready)
                for (const list of Object.values(
                    await core.getByProducts(
                        store,
                        all.map((p) => p.product_id)
                    )
                ))
                    for (const v of list)
                        for (const [key, value] of Object.entries(v.options)) {
                            const name = key.toUpperCase(),
                                val = String(value).toUpperCase();
                            if (!Object.hasOwn(optionChoices, name))
                                Object.defineProperty(optionChoices, name, {
                                    value: [],
                                    enumerable: true,
                                });
                            if (!optionChoices[name].includes(val)) optionChoices[name].push(val);
                        }
            return {
                stores,
                store,
                category,
                selected: product ? selected : 0,
                categories: store ? await model.categories(store) : [],
                products,
                product,
                variants,
                editing:
                    variants.find((v) => Number(v.id) === Number(req.query.variant_id)) || null,
                ready,
                optionChoices,
                optionsVersion: version(variants),
                migrationProducts: all,
            };
        })(req, res, next);
    },
    async rules(req, res, next) {
        return CatalogContext.lookup(async ({ req, db, schema, model, store }) => {
            const product = Input.id(req.params.id);
            await model.lookupProduct(store, product);
            return Core.create(db, schema).getByProduct(store, product);
        })(req, res, next);
    },
    async save(req, res, next) {
        return CatalogContext.write(
            [
                'product_variants',
                'products',
                'production_components',
                'product_price_tiers',
                'orders',
            ],
            async ({ db, schema, store, input }) => {
                const model = Model,
                    core = Core.create(db, schema),
                    product = Input.id(input.product_id),
                    id = Input.id(input.variant_id || 0, 'Varian tidak valid.', 0),
                    command = Input.text(input.command || 'save');
                await model.find('products', store, product, true);
                if (!(await core.isAvailable()) || !(await schema.has('product_price_tiers')))
                    throw new BusinessError(
                        'Pengaturan varian dan harga bertingkat belum tersedia.'
                    );
                const current = await core.getByProduct(store, product),
                    old = current.find((v) => Number(v.id) === id);
                if (id && !old) throw new BusinessError('Varian tidak ditemukan pada produk ini.');
                if (command === 'delete') {
                    if (!old) throw new BusinessError('Pilih varian.');
                    await model.deleteVariant(store, product, id, schema);
                    return { id };
                }
                if (command === 'configure_options') {
                    await configure(model, store, product, current, input, db);
                    return { product_id: product };
                }
                if (command !== 'save') throw new BusinessError('Aksi tidak valid.');
                if (
                    (await Prices.create(db, schema).getByStore(store, 0, false)).some(
                        (r) => Number(r.product_id) === product
                    ) ||
                    (await Laser.create(db, schema).getByStore(store)).some(
                        (r) => Number(r.product_id) === product
                    )
                )
                    throw new BusinessError(
                        'Produk memakai harga paket atau konversi laser. Kelola melalui pengaturannya.'
                    );
                let selected = options(input.option_name, input.option_value);
                if (current.length) {
                    const keys = Object.keys(current[0].options);
                    if (
                        JSON.stringify(keys.map((k) => k.toUpperCase())) !==
                        JSON.stringify(Object.keys(selected))
                    )
                        throw new BusinessError(
                            'Jenis varian sudah berubah. Gunakan Atur Jenis Varian.'
                        );
                    selected = Object.fromEntries(
                        keys.map((key) => [
                            key,
                            current.find(
                                (v) =>
                                    String(v.options[key]).toUpperCase() ===
                                    selected[key.toUpperCase()]
                            )?.options[key] ?? selected[key.toUpperCase()],
                        ])
                    );
                }
                if (
                    current.some(
                        (v) =>
                            Number(v.id) !== id &&
                            json(Object.values(v.options)).toLowerCase() ===
                                json(Object.values(selected)).toLowerCase()
                    )
                )
                    throw new BusinessError('Kombinasi varian yang sama sudah ada.');
                const price = Input.decimal(input.price, 2, 9999999999999.99, true),
                    masters = await core.components.isAvailable(),
                    text = Object.hasOwn(input, 'component_name') || !masters,
                    names = input[text ? 'component_name' : 'component_id'] ?? [],
                    quantities = input.component_quantity ?? [],
                    recipeIds = input.component_row_id ?? names.map(() => 0),
                    newNames = input.component_new_name ?? names.map(() => '');
                if (
                    ![names, quantities, recipeIds, newNames].every(Array.isArray) ||
                    names.length > 100 ||
                    [quantities, recipeIds, newNames].some((a) => a.length !== names.length)
                )
                    throw new BusinessError('Daftar komponen tidak valid.');
                const combined = new Map(),
                    renames = new Map();
                for (let i = 0; i < names.length; i++) {
                    if (String(names[i]).trim() === '' && String(quantities[i]) === '') continue;
                    const recipeId = Input.id(recipeIds[i], 'Baris komponen tidak valid.', 0),
                        recipe = old?.components.find((c) => c.recipe_id === recipeId);
                    if (recipeId && !recipe)
                        throw new BusinessError(
                            'Komponen varian sudah berubah. Muat ulang halaman.'
                        );
                    let name,
                        component = null;
                    if (text) {
                        name = Input.name(names[i], 150, true);
                        if (masters) {
                            if (recipe?.component_id) {
                                if (
                                    renames.has(recipe.component_id) &&
                                    renames.get(recipe.component_id) !== name
                                )
                                    throw new BusinessError(
                                        'Komponen yang sama tidak boleh memiliki dua nama.'
                                    );
                                renames.set(recipe.component_id, name);
                                component = await Components.rename(
                                    model,
                                    store,
                                    recipe.component_id,
                                    name
                                );
                            } else component = await model.component(store, name, schema);
                        }
                    } else
                        component =
                            names[i] === 'new'
                                ? await model.component(
                                      store,
                                      Input.name(newNames[i], 150, true),
                                      schema
                                  )
                                : await model.find(
                                      'production_components',
                                      store,
                                      Input.id(names[i]),
                                      true
                                  );
                    name = component?.name ?? name;
                    const quantity = Number(Input.decimal(quantities[i], 4, 1000000, true)),
                        key = component ? 'id:' + component.id : 'name:' + name,
                        previous = combined.get(key);
                    const total =
                        Math.round(((previous?.quantity || 0) + quantity) * 10000) / 10000;
                    if (total > 1000000)
                        throw new BusinessError('Jumlah komponen maksimal 1.000.000.');
                    combined.set(key, {
                        name,
                        quantity: total,
                        ...(component ? { component_id: component.id } : {}),
                    });
                    if (
                        component &&
                        old &&
                        recipe &&
                        !recipe.component_id &&
                        JSON.stringify(old.options) === JSON.stringify(selected)
                    )
                        await Components.link(
                            model,
                            store,
                            product,
                            old,
                            recipe.name,
                            component.id,
                            true,
                            db
                        );
                }
                const saved = await model.saveOptions(store, product, id, selected, price);
                await model.replaceComponents(saved, [...combined.values()], schema);
                return { id: saved };
            }
        )(req, res, next);
    },
    options(names, values) {
        if (
            !Array.isArray(names) ||
            !Array.isArray(values) ||
            !names.length ||
            names.length > 8 ||
            names.length !== values.length
        )
            throw new BusinessError('Isi 1 sampai 8 pilihan varian.');
        const result = Object.create(null);
        for (let i = 0; i < names.length; i++) {
            const key = Input.name(names[i], 120, true),
                value = Input.name(values[i], 240, true);
            if (
                Buffer.byteLength(key) > 120 ||
                Buffer.byteLength(value) > 240 ||
                Object.hasOwn(result, key)
            )
                throw new BusinessError('Nama pilihan varian tidak valid atau ganda.');
            result[key] = value;
        }
        return result;
    },
    version(variants) {
        return crypto
            .createHash('sha256')
            .update(json(variants.map((v) => [v.id, v.options])))
            .digest('hex');
    },
};

module.exports = VariantController;
