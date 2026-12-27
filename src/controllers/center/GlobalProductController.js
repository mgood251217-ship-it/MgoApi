const GlobalCatalogContext = require('./GlobalCatalogContext');
const Input = require('../../requests/center/GlobalCatalogRequest');
const Service = require('./GlobalCatalogService');
const Variant = require('./GlobalVariantController');
const Provision = require('./GlobalProductProvisionController');
const Components = require('../../models/ProductionComponent');
const { tracksStock } = require('../../utils/productStock');
const BusinessError = require('../../utils/BusinessError');
const keyed = (rows) => Object.fromEntries(rows.map((row) => [row.id, row]));

async function match(model, store, globals, variantGroups, db) {
    const counts = {
            linked: 0,
            already: 0,
            missing_name: 0,
            category: 0,
            unit: 0,
            ambiguous: 0,
            invalid_link: 0,
        },
        ids = new Set(globals.map((g) => Number(g.id))),
        variants = await model.localVariants(store, 0, true);
    for (const product of await model.locals(store, true)) {
        if (Number(product.global_product_id)) {
            counts[ids.has(Number(product.global_product_id)) ? 'already' : 'invalid_link']++;
            continue;
        }
        let matches = globals.filter((g) => Input.fold(g.name) === Input.fold(product.name));
        if (!matches.length) {
            counts.missing_name++;
            continue;
        }
        matches = matches.filter((g) => Input.fold(g.category) === Input.fold(product.category));
        if (!matches.length) {
            counts.category++;
            continue;
        }
        matches = matches.filter((g) => Input.unit(g.unit_type) === Input.unit(product.unit_type));
        if (!matches.length) {
            counts.unit++;
            continue;
        }
        if (matches.length !== 1) {
            counts.ambiguous++;
            continue;
        }
        const id = Number(matches[0].id);
        await model.linkLocal(store, product.product_id, id);
        for (const variant of variants.filter(
            (v) => Number(v.product_id) === Number(product.product_id)
        )) {
            const targets =
                variantGroups.get(id + ':' + Input.variantKey(variant.options_json)) || [];
            if (targets.length === 1)
                await model.linkVariant(store, product.product_id, variant.id, targets[0].id);
        }
        counts.linked++;
    }
    return counts;
}
async function importProduct(model, store, product, globals, db, schema) {
    if (!(await schema.has('global_products', 'track_stock')))
        throw new BusinessError('Pengaturan kelola stok master belum tersedia.');
    const source = (await model.locals(store, true)).find((p) => Number(p.product_id) === product);
    if (!source) throw new BusinessError('Produk sumber tidak ditemukan.');
    if (Number(source.global_product_id))
        throw new BusinessError('Produk sumber sudah memiliki hubungan global.');
    const data = Input.master({
        name: source.name,
        category: source.category,
        unit_type: source.unit_type,
        track_stock: String(Number(tracksStock(source))),
    });
    if (
        globals.some(
            (g) =>
                Input.fold(g.name) === data.name &&
                Input.fold(g.category) === data.category &&
                Input.unit(g.unit_type) === data.unit_type
        )
    )
        throw new BusinessError('Master Produk yang sama sudah ada. Hubungkan ke master tersebut.');
    const prepared = (await model.localVariants(store, product, true)).map((v) => {
        const source = Input.parseOptions(v.options_json),
            options = Variant.formOptions(
                Object.keys(source),
                Object.values(source).map((value) => String(value))
            );
        return { id: v.id, options, key: Input.variantKey(options) };
    });
    const { scope, fields, ...values } = data;
    if (await schema.has('global_products', 'failed_price')) values.failed_price = '0';
    const id = await model.saveMaster(0, values, schema),
        created = new Map();
    await model.linkLocal(store, product, id);
    for (const v of prepared) {
        if (!created.has(v.key))
            created.set(
                v.key,
                await model.saveGlobalVariant(
                    0,
                    id,
                    {
                        options_json: Input.json(v.options),
                        combination_key: Variant.hash(v.key),
                    },
                    schema
                )
            );
        await model.linkVariant(store, product, v.id, created.get(v.key));
    }
    return { id, variants: created.size };
}

const GlobalProductController = {
    async index(req, res, next) {
        return GlobalCatalogContext.endpoint('products', false, async ({ req, db, model, schema }) => {
            const ready = await model.ready(schema),
                failureReady = ready && (await schema.has('global_products', 'failed_price')),
                variantFailureReady =
                    ready &&
                    failureReady &&
                    (await schema.has('global_product_variants', 'failed_price')),
                stockTrackingReady = await schema.has('products', 'track_stock'),
                globalStockTrackingReady =
                    ready && (await schema.has('global_products', 'track_stock'));
            let tab = req.query.tab ?? 'prices';
            if (tab === 'failures') tab = 'prices';
            if (!['prices', 'links', 'import'].includes(tab))
                throw new BusinessError('Halaman tidak valid.');
            const globals = ready ? await model.all(false) : [],
                stores = ready ? await model.stores(false) : [],
                categories = [...new Set(globals.map((g) => g.category))];
            let globalId = ready ? Input.id(req.query.global_id ?? 0, 'Master tidak valid.', 0) : 0,
                store = ready
                    ? Input.id(
                          req.query.store_id ??
                              (stores.some((s) => Number(s.store_id) === 5)
                                  ? 5
                                  : (stores[0]?.store_id ?? 0)),
                          'Toko tidak valid.',
                          0
                      )
                    : 0,
                product = ready ? Input.id(req.query.product_id ?? 0, 'Produk tidak valid.', 0) : 0,
                selected = globals.find((g) => Number(g.id) === globalId) || null;
            if (globalId && !selected) throw new BusinessError('Master Produk tidak ditemukan.');
            if (store && !stores.some((s) => Number(s.store_id) === store))
                throw new BusinessError('Toko tidak ditemukan.');
            let category = Input.text(
                req.query.global_category ?? selected?.category ?? categories[0] ?? ''
            );
            if (!categories.includes(category)) category = categories[0] ?? '';
            const globalOptions = globals.filter((g) => g.category === category);
            if (selected && selected.category !== category) {
                globalId = 0;
                selected = null;
            }
            const variants = globalId ? await model.variants(globalId, false) : [],
                products = ready && store ? await model.locals(store, false) : [],
                names = new Map(globals.map((g) => [Number(g.id), g.name]));
            for (const row of products) {
                row.global_name = names.get(Number(row.global_product_id)) ?? null;
                row.global_status =
                    row.global_name !== null
                        ? 'linked'
                        : Number(row.global_product_id)
                          ? 'missing'
                          : 'unlinked';
            }
            let local = products.find((p) => Number(p.product_id) === product) || null;
            if (product && !local)
                throw new BusinessError('Produk lokal tidak ditemukan pada toko ini.');
            const localCategories = [...new Set(products.map((p) => p.category))];
            let localCategory = Input.text(
                req.query.local_category ?? local?.category ?? localCategories[0] ?? ''
            );
            if (!localCategories.includes(localCategory)) localCategory = localCategories[0] ?? '';
            const localOptions = products.filter((p) => p.category === localCategory);
            if (local && local.category !== localCategory) {
                product = 0;
                local = null;
            }
            const localVariants = local ? await model.localVariants(store, product, false) : [],
                importSource = tab === 'import' ? local : null,
                importDuplicate = importSource
                    ? globals.find(
                          (g) =>
                              Input.fold(g.name) === Input.fold(local.name) &&
                              Input.fold(g.category) === Input.fold(local.category) &&
                              Input.unit(g.unit_type) === Input.unit(local.unit_type)
                      ) || null
                    : null;
            const linked = globalId ? await model.linked(globalId, false) : [],
                linkedSummary = {
                    products: linked.length,
                    stores: new Set(linked.map((p) => Number(p.store_id))).size,
                },
                sales =
                    globalId && variants.length
                        ? await model.saleVariants(globalId, null, false)
                        : [],
                variantSales = {};
            for (const row of sales) {
                const id = Number(row.global_variant_id);
                if (!variantSales[id])
                    variantSales[id] = {
                        id,
                        variant_count: 0,
                        store_count: 0,
                        min_price: row.price,
                        max_price: row.price,
                        _stores: new Set(),
                    };
                const item = variantSales[id];
                item.variant_count++;
                item._stores.add(Number(row.store_id));
                item.min_price =
                    Number(item.min_price) < Number(row.price) ? item.min_price : row.price;
                item.max_price =
                    Number(item.max_price) > Number(row.price) ? item.max_price : row.price;
            }
            for (const row of Object.values(variantSales)) {
                row.store_count = row._stores.size;
                delete row._stores;
            }
            const provisionRecipes = {},
                sources = new Map(),
                variantChoices = Object.create(null);
            if (variants.length && tab === 'prices')
                for (const row of await model.recipes(
                    globalId,
                    await Components.isAvailable(schema)
                )) {
                    const id = Number(row.global_variant_id);
                    if (!sources.has(id)) sources.set(id, Number(row.variant_id));
                    if (sources.get(id) === Number(row.variant_id))
                        (provisionRecipes[id] ||= []).push({
                            name: row.name,
                            quantity: row.quantity,
                        });
                }
            for (const row of variants)
                for (const [name, value] of Object.entries(Input.parseOptions(row.options_json))) {
                    if (!['string', 'number', 'boolean'].includes(typeof value)) continue;
                    const key = Input.fold(name),
                        option = Input.fold(String(value));
                    if (!Object.hasOwn(variantChoices, key)) variantChoices[key] = [];
                    if (!variantChoices[key].includes(option)) variantChoices[key].push(option);
                }
            const catalogSummary =
                tab === 'prices' && req.query.modal_only !== '1'
                    ? keyed(await model.summary(globalOptions.map((g) => g.id)))
                    : {};
            return {
                catalogSummary,
                provisionRecipes,
                importSource,
                importDuplicate,
                variantChoices,
                variantSales,
                linkedCount: products.filter((p) => p.global_status === 'linked').length,
                productCount: products.length,
                linkedSummary,
                stockTrackingReady,
                globalStockTrackingReady,
                ready,
                failureReady,
                variantFailureReady,
                globals,
                globalOptions,
                categories,
                category,
                variants,
                stores,
                products,
                localOptions,
                localCategories,
                localCategory,
                localVariants,
                selected,
                local,
                globalId,
                store,
                product,
                tab,
            };
        })(req, res, next);
    },
    async linkOptions(req, res, next) {
        return GlobalCatalogContext.endpoint('products', false, async ({ req, db, model, schema }) => {
            if (!(await model.ready(schema)))
                throw new BusinessError('Skema Master Produk belum tersedia.');
            const store = Input.id(req.query.store_id),
                product = Input.id(req.query.product_id),
                local = (await model.locals(store, false)).find(
                    (p) => Number(p.product_id) === product
                );
            if (!local) throw new BusinessError('Produk lokal tidak ditemukan pada toko ini.');
            const globals = await model.all(false);
            let global = Input.id(
                req.query.global_id ?? local.global_product_id ?? 0,
                'Master tidak valid.',
                0
            );
            if (!globals.some((g) => Number(g.id) === global)) global = 0;
            return {
                local,
                globals,
                global_id: global,
                local_variants: await model.localVariants(store, product, false),
                variants: global ? await model.variants(global, false) : [],
            };
        })(req, res, next);
    },
    async save(req, res, next) {
        return GlobalCatalogContext.endpoint('products', true, async ({ req, db, model, schema, stores, input }) => {
            let id = Input.id(input.global_id ?? 0, 'Master tidak valid.', 0);
            const store = Input.id(input.store_id ?? 0, 'Toko tidak valid.', 0),
                product = Input.id(input.product_id ?? 0, 'Produk tidak valid.', 0),
                command = Input.text(input.command),
                globals = await model.all(true),
                old = globals.find((g) => Number(g.id) === id);
            if (id && !old) throw new BusinessError('Master Produk tidak ditemukan.');
            let cache = [],
                modules = ['products', 'failures'],
                result = {};
            if (
                [
                    'edit_variant',
                    'provide_all',
                    'add_variant',
                    'prices',
                    'failure_prices',
                    'variant_sale_prices',
                ].includes(command) &&
                !old
            )
                throw new BusinessError('Pilih master produk terlebih dahulu.');
            if (command === 'edit_variant') {
                const edited = await Variant.edit(model, id, input, db, schema);
                cache = edited.stores;
                result.updated = edited.updated;
                modules.push('product_variants', 'orders');
            } else if (command === 'provide_all') {
                const provided = await Provision.provide(
                    model,
                    old,
                    stores,
                    input,
                    req.administrator.administrator_id,
                    db,
                    schema
                );
                cache = provided.stores;
                result = { counts: provided.counts, issues: provided.issues };
                modules.push('categories', 'product_variants', 'production_components', 'orders');
            } else if (command === 'import_product') {
                if (!stores.some((s) => Number(s.store_id) === store))
                    throw new BusinessError('Toko sumber tidak ditemukan.');
                const imported = await importProduct(model, store, product, globals, db, schema);
                id = imported.id;
                result.variants = imported.variants;
                cache = [store];
                modules.push('product_variants', 'orders');
            } else if (command === 'variant_sale_prices') {
                const updated = await Variant.salePrices(model, id, input, db, schema);
                cache = updated.stores;
                result.updated = updated.updated;
                modules.push('product_variants', 'product_price_tiers', 'orders');
            } else if (command === 'add_variant') {
                const variant = await Variant.add(model, id, input, db, schema);
                result.variant_id = variant;
                if (String(input.add_to_stores) === '1') {
                    const provided = await Provision.provide(
                        model,
                        old,
                        stores,
                        {
                            ...input,
                            provide_price: input.provide_new_price ?? 0,
                            provide_variant_ids: [variant],
                            provide_variant_prices: {
                                [variant]: input.provide_new_price ?? '',
                            },
                            provide_recipes: { [variant]: input.provide_new_recipes ?? [] },
                        },
                        req.administrator.administrator_id,
                        db,
                        schema
                    );
                    cache = provided.stores;
                    result.counts = provided.counts;
                    result.issues = provided.issues;
                    modules.push(
                        'categories',
                        'product_variants',
                        'production_components',
                        'orders'
                    );
                } else cache = await Service.linkedStores(model, id, db);
            } else if (['prices', 'failure_prices'].includes(command)) {
                const variants = await model.variants(id, false),
                    maklun = command === 'prices',
                    failure =
                        command === 'failure_prices' ||
                        Object.hasOwn(input, 'failed_price') ||
                        Object.hasOwn(input, 'variant_failure_prices'),
                    prices = maklun ? Variant.prices(input.variant_prices, variants) : {},
                    failures = failure
                        ? Variant.prices(input.variant_failure_prices, variants)
                        : {};
                if (failure && !(await schema.has('global_products', 'failed_price')))
                    throw new BusinessError('Harga kegagalan global belum tersedia.');
                if (
                    Object.keys(failures).length &&
                    !(await schema.has('global_product_variants', 'failed_price'))
                )
                    throw new BusinessError('Harga kegagalan varian belum tersedia.');
                await model.saveMaster(
                    id,
                    {
                        ...(maklun
                            ? {
                                  maklun_price: Input.price(input.maklun_price ?? old.maklun_price),
                              }
                            : {}),
                        ...(failure
                            ? {
                                  failed_price: Input.price(input.failed_price ?? old.failed_price),
                              }
                            : {}),
                    },
                    schema
                );
                for (const [variant, price] of Object.entries(prices))
                    await model.saveGlobalVariant(
                        Number(variant),
                        id,
                        { maklun_price: price },
                        schema
                    );
                for (const [variant, price] of Object.entries(failures))
                    await model.saveGlobalVariant(
                        Number(variant),
                        id,
                        { failed_price: price },
                        schema
                    );
                cache = await Service.linkedStores(model, id, db);
            } else if (command === 'save') {
                const { scope, fields, ...data } = Input.master(input, old),
                    variants = id ? await model.variants(id, false) : [],
                    prices = Variant.prices(input.variant_prices, variants);
                id = await model.saveMaster(id, data, schema);
                for (const [variant, price] of Object.entries(prices))
                    await model.saveGlobalVariant(
                        Number(variant),
                        id,
                        { maklun_price: price },
                        schema
                    );
                if (scope === 'linked') {
                    result.updated = await Service.propagate(
                        model,
                        id,
                        fields,
                        data,
                        input,
                        db,
                        schema
                    );
                    modules.push('orders');
                    if (fields.includes('category')) modules.push('categories');
                }
                cache = await Service.linkedStores(model, id, db);
            } else if (['match', 'link'].includes(command)) {
                if (!stores.some((s) => Number(s.store_id) === store))
                    throw new BusinessError('Toko tidak ditemukan.');
                if (command === 'match') {
                    cache =
                        String(input.all_stores) === '1'
                            ? stores.map((s) => Number(s.store_id))
                            : [store];
                    const groups = new Map();
                    for (const v of await model.variants(0, false)) {
                        const key = v.global_product_id + ':' + Input.variantKey(v.options_json);
                        groups.set(key, [...(groups.get(key) || []), v]);
                    }
                    const counts = {};
                    for (const target of cache)
                        for (const [key, value] of Object.entries(
                            await match(model, target, globals, groups, db)
                        ))
                            counts[key] = (counts[key] || 0) + value;
                    result.counts = counts;
                } else {
                    const local = await model.find('products', store, product, true);
                    if (old && Input.unit(local.unit_type) !== Input.unit(old.unit_type))
                        throw new BusinessError('Satuan produk lokal dan global berbeda.');
                    const variants = id ? await model.variants(id, false) : [],
                        locals = await model.localVariants(store, product, true),
                        links = Input.map(input.variant_links);
                    for (const key of Object.keys(links))
                        if (!locals.some((v) => Number(v.id) === Input.id(key)))
                            throw new BusinessError('Varian lokal tidak sesuai.');
                    const prepared = locals.map((v) => {
                        const value = links[v.id] ?? '';
                        if (value === '') return { id: v.id, target: null };
                        const target = Input.id(value);
                        if (!id || !variants.some((g) => Number(g.id) === target))
                            throw new BusinessError('Varian global tidak sesuai dengan produknya.');
                        return { id: v.id, target };
                    });
                    await model.linkLocal(store, product, id || null);
                    for (const v of prepared)
                        await model.linkVariant(store, product, v.id, v.target);
                    cache = [store];
                }
            } else throw new BusinessError('Aksi tidak valid.');
            return { global_id: id, ...result, _stores: cache, _modules: modules };
        })(req, res, next);
    },
};

module.exports = GlobalProductController;
