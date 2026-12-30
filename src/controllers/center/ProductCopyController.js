const Model = require('../../models/center/Product');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/CatalogRequest');
const Variants = require('../ProductVariantController');
const Bundles = require('../ProductBundleController');
const Laser = require('../ProductLaserConversionController');
const Packages = require('../ProductFinishingPriceController');
const Finishings = require('../../models/ProductFinishing');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const { tracksStock, productUnitType } = require('../../utils/productStock');
const { dateTime } = require('../../utils/orderValues');

const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
const fold = (value) => String(value).trim().toUpperCase();
async function category(model, target, name) {
    if (!name) throw new BusinessError('Kategori sumber tidak valid.');
    const old = await model.matching('categories', target, { name });
    return (
        old?.category_id ||
        (await model.insert(
            'categories',
            {
                store_id: target,
                name,
                created_at: dateTime(),
                updated_at: dateTime(),
            }
        ))
    );
}
async function finishing(model, source, target, id, map, strict = true) {
    if (map.has(id)) return map.get(id);
    const row = (await model.finishings(source)).find((f) => Number(f.finishing_id) === id);
    if (!row) throw new BusinessError('Finishing sumber tidak tersedia.');
    const cat = await category(model, target, row.category),
        old = await model.matching('finishings', target, {
            category_id: cat,
            name: row.name,
        });
    if (old && strict && productUnitType(old) !== productUnitType(row))
        throw new BusinessError('Satuan finishing berbeda di cabang tujuan.');
    const next =
        old?.finishing_id ||
        (await model.insert(
            'finishings',
            {
                category_id: cat,
                unit_type: row.unit_type === '~' ? 'PCS' : row.unit_type,
                name: row.name,
                price: row.price,
                store_id: target,
                stock: 0,
                track_stock: Number(tracksStock(row)),
            }
        ));
    if (!old || productUnitType(old) === productUnitType(row))
        await model.copyGlobal('finishings', id, next);
    map.set(id, Number(next));
    return Number(next);
}
async function variants(model, core, source, target, product, next, map, configured) {
    const rows = await core.getByProduct(source, product),
        current = await core.getByProduct(target, next);
    if (!rows.length) return;
    if (configured)
        throw new BusinessError(
            'Produk tujuan memakai paket atau konversi laser; varian tidak dapat ditambahkan.'
        );
    const groups = Object.keys((current[0] || rows[0]).options),
        masters = await core.components.isAvailable();
    for (const row of rows) {
        if (JSON.stringify(Object.keys(row.options).map(fold)) !== JSON.stringify(groups.map(fold)))
            throw new BusinessError('Jenis atau urutan pilihan varian tujuan berbeda.');
        const options = Object.fromEntries(
            groups.map((key, i) => {
                const value = Object.values(row.options)[i];
                return [
                    key,
                    current.find((v) => fold(v.options[key]) === fold(value))?.options[key] ??
                        value,
                ];
            })
        );
        const old = current.find(
            (v) =>
                JSON.stringify(Object.values(v.options).map(fold)) ===
                JSON.stringify(Object.values(options).map(fold))
        );
        const id = old?.id || (await model.saveOptions(target, next, 0, options, row.price));
        map.set(Number(row.id), Number(id));
        await model.copyGlobal('product_variants', row.id, id);
        if (old) continue;
        const combined = new Map();
        for (const c of row.components) {
            const master = masters
                    ? await model.component(target, Input.name(c.name, 150, true))
                    : null,
                key = master ? 'id:' + master.id : 'name:' + c.name,
                previous = combined.get(key),
                quantity =
                    Math.round(
                        ((previous?.quantity || 0) +
                            Number(Input.decimal(c.quantity, 4, 1000000, true))) *
                            10000
                    ) / 10000;
            if (quantity > 1000000) throw new BusinessError('Jumlah komponen terlalu besar.');
            combined.set(key, {
                name: master?.name || c.name,
                quantity,
                ...(master ? { component_id: master.id } : {}),
            });
        }
        await model.replaceComponents(id, [...combined.values()]);
        for (const tier of await model.rowsByProduct(
                'product_variant_price_tiers',
                source,
                product,
                row.id
            ))
                await model.insert(
                    'product_variant_price_tiers',
                    {
                        ...tier,
                        store_id: target,
                        product_id: next,
                        product_variant_id: id,
                    }
                );
        current.push({ id, options });
    }
}
function copy(onlyFinishings) {
    return async (req, res) => {
        const source = req.centerStore,
            input = req.body,
            ids = Input.ids(input[onlyFinishings ? 'finishing_ids' : 'product_ids']),
            targets = Input.ids(input.target_store_ids ?? [input.target_store_id]);
        if (!ids.length || !targets.length || targets.includes(source))
            throw new BusinessError('Pilih sumber dan cabang tujuan yang berbeda.');
        const counts = await transaction(async (db) => {
            const model = Model,
                stores = Stores,
                core = Variants.create(db),
                bundles = Bundles.create(db),
                laser = Laser.create(db),
                packages = Packages.create(db),
                allowed = Finishings;
            for (const store of [source, ...targets].sort((a, b) => a - b))
                await stores.authorize(store, req.administrator.administrator_id, true);
            const result = { products: 0, finishings: 0, skipped: 0, bundles: 0 };
            if (onlyFinishings) {
                for (const id of ids) await model.find('finishings', source, id, true);
                for (const target of targets)
                    for (const id of ids) {
                        const before = (await model.finishings(target)).length;
                        await finishing(model, source, target, id, new Map(), false);
                        if ((await model.finishings(target)).length > before) result.finishings++;
                        else result.skipped++;
                    }
                return result;
            }
            const all = await model.products(source),
                dependencies = new Set(ids),
                definitions = new Map(),
                rules = await laser.getByStore(source);
            for (const id of ids) {
                if (!all.some((p) => Number(p.product_id) === id))
                    throw new BusinessError('Produk sumber tidak tersedia.');
                const bundle = await bundles.model.find(source, id);
                if (bundle) {
                    const context = {
                        products: new Map(all.map((p) => [Number(p.product_id), p])),
                        parents: new Set(
                            (await bundles.model.getByStore(source)).map((b) =>
                                Number(b.product_id)
                            )
                        ),
                        variants: await core.getByProducts(
                            source,
                            all.map((p) => p.product_id)
                        ),
                        laser: await laser.getByStore(source, true),
                    };
                    for (const item of bundles.compile(bundle, context)) {
                        dependencies.add(Number(item.product.product_id));
                        if (item.laser) dependencies.add(Number(item.laser.laser_product_id));
                    }
                    definitions.set(id, bundle);
                }
            }
            const laserRules = rules.filter((r) => dependencies.has(Number(r.product_id)));
            for (const rule of laserRules) {
                if (!rule.valid) throw new BusinessError('Konversi laser sumber tidak valid.');
                dependencies.add(Number(rule.laser_product_id));
            }
            const products = [...dependencies].map((id) =>
                all.find((p) => Number(p.product_id) === id)
            );
            if (products.some((p) => !p))
                throw new BusinessError('Produk pendukung sumber tidak lengkap.');
            for (const target of targets) {
                const productMap = new Map(),
                    variantMap = new Map(),
                    laserMap = new Map(),
                    finishingMap = new Map(),
                    configured = new Set(
                        [
                            ...(await packages.getByStore(target, 0, false)),
                            ...(await laser.getByStore(target)),
                        ].map((r) => Number(r.product_id))
                    );
                for (const row of products) {
                    const cat = await category(model, target, row.category),
                        old = await model.matching('products', target, {
                            category_id: cat,
                            name: row.name,
                        });
                    if (old && productUnitType(old) !== productUnitType(row))
                        throw new BusinessError(
                            'Satuan produk ' + row.name + ' berbeda di cabang tujuan.'
                        );
                    const id = Number(
                        old?.product_id ||
                            (await model.insert(
                                'products',
                                {
                                    store_id: target,
                                    category_id: cat,
                                    name: row.name,
                                    unit_type: row.unit_type === '~' ? 'PCS' : row.unit_type,
                                    price: row.price,
                                    stock: 0,
                                    track_stock: Number(tracksStock(row)),
                                }
                            ))
                    );
                    productMap.set(Number(row.product_id), id);
                    if (old) result.skipped++;
                    else result.products++;
                    await variants(
                        model,
                        core,
                        source,
                        target,
                        Number(row.product_id),
                        id,
                        variantMap,
                        configured.has(id) || !!(await bundles.model.find(target, id))
                    );
                    await model.copyGlobal('products', row.product_id, id);
                    if (!old) {
                        const mapped = [];
                        for (const f of await allowed.getByProduct(
                            source,
                            row.product_id
                        ))
                            mapped.push(
                                await finishing(
                                    model,
                                    source,
                                    target,
                                    Number(f.finishing_id),
                                    finishingMap,
                                    true
                                )
                            );
                        await model.productFinishings(id, mapped);
                    }
                }
                for (const rule of laserRules) {
                    const product = productMap.get(Number(rule.product_id));
                    if (
                        (await packages.getByStore(target, 0, false)).some(
                            (r) => Number(r.product_id) === product
                        ) ||
                        (await core.getByProduct(target, product)).length ||
                        (await bundles.model.find(target, product))
                    )
                        throw new BusinessError(
                            'Produk tujuan memakai varian atau paket; konversi laser tidak dapat ditambahkan.'
                        );
                    const finishingIds = [];
                    for (const id of Laser.finishingIds(rule.finishing_ids))
                        finishingIds.push(
                            await finishing(
                                model,
                                source,
                                target,
                                id,
                                finishingMap,
                                true
                            )
                        );
                    finishingIds.sort((a, b) => a - b);
                    const unique = {
                        product_id: product,
                        laser_product_id: productMap.get(Number(rule.laser_product_id)),
                        size: rule.size,
                        finishing_ids: finishingIds.join(','),
                    };
                    const matches = (await laser.getByStore(target)).filter(
                        (r) =>
                            Number(r.product_id) === product &&
                            Number(r.laser_product_id) === unique.laser_product_id &&
                            fold(Laser.normalizeSize(r.size)) ===
                                fold(Laser.normalizeSize(rule.size)) &&
                            JSON.stringify(Laser.finishingIds(r.finishing_ids)) ===
                                JSON.stringify(finishingIds)
                    );
                    if (
                        matches.length > 1 ||
                        matches.some(
                            (r) =>
                                !r.valid ||
                                Number(r.product_quantity) !== Number(rule.product_quantity) ||
                                Number(r.print_quantity) !== Number(rule.print_quantity)
                        )
                    )
                        throw new BusinessError(
                            'Konversi laser tujuan duplikat atau rasionya berbeda.'
                        );
                    const id =
                        matches[0]?.id ||
                        (await model.insert(
                            'product_laser_conversion',
                            {
                                ...unique,
                                store_id: target,
                                product_quantity: rule.product_quantity,
                                print_quantity: rule.print_quantity,
                                price: rule.price,
                            }
                        ));
                    laserMap.set(Number(rule.id), Number(id));
                }
                for (const [oldId, bundle] of definitions) {
                    const product = productMap.get(oldId);
                    if (await bundles.model.find(target, product)) continue;
                    if (configured.has(product))
                        throw new BusinessError(
                            'Produk induk tujuan memakai paket atau konversi laser.'
                        );
                    const destination = await model.products(target),
                        parent = destination.find((p) => Number(p.product_id) === product);
                    if (
                        !parent ||
                        fold(parent.category) !== 'PELENGKAP' ||
                        !['PCS', '~'].includes(parent.unit_type) ||
                        tracksStock(parent) ||
                        (await core.getByProduct(target, product)).length
                    )
                        throw new BusinessError(
                            'Induk paket tujuan harus PELENGKAP PCS tanpa Kelola stok atau varian sendiri.'
                        );
                    const mappedItems = bundle.items.map((item) => ({
                        ...item,
                        product_id: productMap.get(Number(item.product_id)),
                        product_variant_id: item.product_variant_id
                            ? variantMap.get(Number(item.product_variant_id))
                            : null,
                        laser_conversion_id: item.laser_conversion_id
                            ? laserMap.get(Number(item.laser_conversion_id))
                            : null,
                    }));
                    bundles.compile(
                        { product_id: product, items: mappedItems },
                        {
                            products: new Map(destination.map((p) => [Number(p.product_id), p])),
                            parents: new Set(
                                (await bundles.model.getByStore(target)).map((b) =>
                                    Number(b.product_id)
                                )
                            ),
                            variants: await core.getByProducts(
                                target,
                                destination.map((p) => p.product_id)
                            ),
                            laser: await laser.getByStore(target, true),
                        }
                    );
                    const id = await model.insert(
                        'product_bundles',
                        {
                            store_id: target,
                            product_id: product,
                            price: bundle.price,
                        }
                    );
                    for (const item of bundle.items) {
                        const nextProduct = productMap.get(Number(item.product_id)),
                            nextVariant = item.product_variant_id
                                ? variantMap.get(Number(item.product_variant_id))
                                : null,
                            nextLaser = item.laser_conversion_id
                                ? laserMap.get(Number(item.laser_conversion_id))
                                : null;
                        if (
                            !nextProduct ||
                            (item.product_variant_id && !nextVariant) ||
                            (item.laser_conversion_id && !nextLaser)
                        )
                            throw new BusinessError('Relasi isi paket tidak lengkap.');
                        await model.insert(
                            'product_bundle_items',
                            {
                                bundle_id: id,
                                product_id: nextProduct,
                                product_variant_id: nextVariant,
                                laser_conversion_id: nextLaser,
                                quantity: item.quantity,
                                size: item.size,
                            }
                        );
                    }
                    result.bundles++;
                }
            }
            return result;
        });
        return success(res, {
            ...counts,
            cache_updated: await publish(targets, require('./ProductController').modules),
        });
    };
}
const ProductCopyController = {
    async products(req, res, next) {
        return copy(false)(req, res, next);
    },
    async finishings(req, res, next) {
        return copy(true)(req, res, next);
    },
};

module.exports = ProductCopyController;
