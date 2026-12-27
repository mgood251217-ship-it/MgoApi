const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
const Model = require('../../models/center/Product');
const Variant = require('../ProductVariantController');
const Tier = require('../ProductPriceTierController');
const Bundles = require('../ProductBundleController');
const Laser = require('../ProductLaserConversionController');
const { tracksStock } = require('../../utils/productStock');
const BusinessError = require('../../utils/BusinessError');

const ProductMigrationController = {
    async migrate(req, res, next) {
        return CatalogContext.write(
            require('./ProductController').modules,
            async ({ db, schema, store, input }) => {
                const model = Model,
                    sources = Input.ids(input.source_product_ids ?? [input.source_product_id]),
                    target = Input.id(input.target_product_id),
                    variantId = Input.id(
                        input.target_variant_id || 0,
                        'Varian tujuan tidak valid.',
                        0
                    ),
                    sourceVariant = Input.id(
                        input.source_variant_id || 0,
                        'Varian asal tidak valid.',
                        0
                    ),
                    deleting = String(input.delete_source_products || 0) === '1';
                if (
                    !sources.length ||
                    (!sourceVariant && sources.includes(target)) ||
                    (sourceVariant && (sources.length !== 1 || deleting))
                )
                    throw new BusinessError(
                        'Pilih sumber dan tujuan yang berbeda. Produk asal tidak dihapus pada migrasi varian.'
                    );
                if (!['0', '1'].includes(String(input.delete_source_products ?? 0)))
                    throw new BusinessError('Pilihan hapus produk asal tidak valid.');
                const all = await model.products(store),
                    next = all.find((p) => Number(p.product_id) === target),
                    old = sources.map((id) => all.find((p) => Number(p.product_id) === id));
                if (
                    !next ||
                    old.some((p) => !p) ||
                    (!sourceVariant &&
                        old.some((p) => Number(p.category_id) !== Number(next.category_id)))
                )
                    throw new BusinessError('Produk harus berada di toko dan kategori yang sama.');
                const core = Variant.create(db, schema),
                    tiers = Tier.create(db, schema),
                    bundles = Bundles.create(db, schema);
                if ((await bundles.model.parentIds(store, [...sources, target], schema)).length)
                    throw new BusinessError('Paket gabungan dikelola melalui Harga Paket.');
                if (
                    sourceVariant &&
                    !(await core.getByProduct(store, sources[0])).some(
                        (v) => Number(v.id) === sourceVariant
                    )
                )
                    throw new BusinessError('Varian asal tidak tersedia.');
                if (sourceVariant && target === sources[0] && variantId === sourceVariant)
                    throw new BusinessError('Varian tujuan harus berbeda.');
                const variants = await core.getByProduct(store, target),
                    selected = new Map();
                if (
                    input.source_variant_ids &&
                    !Array.isArray(input.source_variant_ids) &&
                    typeof input.source_variant_ids !== 'object'
                )
                    throw new BusinessError('Pilihan varian tiap produk tidak valid.');
                if (
                    sourceVariant &&
                    input.source_variant_ids &&
                    Object.keys(input.source_variant_ids).length
                )
                    throw new BusinessError('Pilih satu varian tujuan.');
                for (const source of sources) {
                    const id =
                            input.source_variant_ids && Object.keys(input.source_variant_ids).length
                                ? Input.id(input.source_variant_ids[source])
                                : variantId,
                        variant = variants.find((v) => Number(v.id) === id);
                    if ((variants.length || id) && !variant)
                        throw new BusinessError('Pilih varian tujuan untuk setiap produk asal.');
                    if (variant) selected.set(source, variant);
                }
                const finishingIds = Input.ids(
                        input.target_finishing_ids ??
                            (input.target_finishing_id ? [input.target_finishing_id] : [])
                    ),
                    finishings = await model.finishings(store);
                for (const id of finishingIds)
                    if (
                        !finishings.some(
                            (f) =>
                                Number(f.finishing_id) === id &&
                                Number(f.category_id) === Number(next.category_id)
                        )
                    )
                        throw new BusinessError('Pilih finishing pada kategori dan toko tujuan.');
                const updateVariant = selected.size > 0 || sourceVariant > 0,
                    items = await model.migrationItems(store, sources, sourceVariant),
                    orders = new Set();
                if (updateVariant && !(await tiers.isAvailable()))
                    throw new BusinessError('Pengaturan harga varian belum tersedia.');
                for (const row of items) {
                    const data = { product_id: target };
                    orders.add(Number(row.order_id));
                    if (updateVariant || finishingIds.length) {
                        if (row.product_finishing_price_id || row.laser_product_id)
                            throw new BusinessError(
                                'Item paket atau konversi laser dikelola melalui pengaturannya.'
                            );
                        let pricing = Tier.snapshot(row);
                        if (pricing?.bundle)
                            throw new BusinessError(
                                'Item paket gabungan tidak dimigrasikan sebagai produk biasa.'
                            );
                        const variant = selected.get(Number(row.product_id));
                        if (updateVariant) {
                            const snapshot = variant
                                ? {
                                      ...variant,
                                      category: next.category,
                                      unit_type: next.unit_type,
                                      product_name: next.name,
                                      price:
                                          Variant.snapshot(row)?.price ??
                                          pricing?.base ??
                                          Number(
                                              old.find(
                                                  (p) =>
                                                      Number(p.product_id) ===
                                                      Number(row.product_id)
                                              ).price
                                          ),
                                  }
                                : null;
                            data.product_variant_id = snapshot?.id ?? null;
                            data.product_variant_data = snapshot
                                ? JSON.stringify(Variant.productionData(snapshot))
                                : null;
                            const saved = pricing;
                            pricing = pricing || {
                                rules: [],
                                measure: Tier.measure(next),
                                factor: 1,
                                discount: Number(row.migration_discount),
                                stock: await tiers.legacyStock(row),
                            };
                            const measure = Tier.measure(next),
                                size = String(row.size).match(/^([\d.]+)x([\d.]+)$/i);
                            if (!saved || pricing.measure !== measure) {
                                pricing.measure = measure;
                                pricing.factor =
                                    ['m2', 'cm2'].includes(measure) && size
                                        ? Number(size[1]) * Number(size[2])
                                        : 1;
                            }
                            if (Tier.isWeightMaterial(next) && Tier.weightFromSize(row.size) > 0)
                                pricing.factor = Tier.weightFromSize(row.size);
                            if (snapshot) pricing.variant = snapshot.id;
                            else delete pricing.variant;
                            delete pricing.variant_tiers;
                            pricing.normal = Number(row.unit);
                            pricing.base = Number(snapshot?.price ?? next.price);
                            pricing.migration_product_ids = [
                                ...new Set([
                                    ...(pricing.migration_product_ids || []),
                                    Number(row.product_id),
                                ]),
                            ];
                            pricing.stock.products = { ...pricing.stock.products };
                            delete pricing.stock.products[row.product_id];
                            if (tracksStock(next))
                                pricing.stock.products[target] =
                                    (await tiers.legacyStock({ ...row, product_id: target }))
                                        .products[target] ?? 1;
                        }
                        const existing = Laser.finishingIds(row.finishing),
                            added = finishingIds.filter((id) => !existing.includes(id));
                        if (finishingIds.length) {
                            if (
                                !/^\d+(?:\s*,\s*\d+)*$/.test(String(row.finishing).trim()) &&
                                !['', '-'].includes(String(row.finishing).trim())
                            )
                                throw new BusinessError('Finishing lama tidak valid.');
                            data.finishing = [...existing, ...added]
                                .sort((a, b) => a - b)
                                .join(',');
                            if (pricing) {
                                const size =
                                        String(next.category).toUpperCase() !== 'ANEKA CETAK'
                                            ? String(row.size).match(/^([\d.]+)x([\d.]+)$/i)
                                            : null,
                                    factor = size ? Number(size[1]) * Number(size[2]) || 1 : 1;
                                pricing.stock.finishings = { ...pricing.stock.finishings };
                                for (const id of added)
                                    if (
                                        tracksStock(
                                            finishings.find((f) => Number(f.finishing_id) === id)
                                        )
                                    )
                                        pricing.stock.finishings[id] = factor;
                            }
                        }
                        if (await tiers.isAvailable())
                            data.tier_price_data = pricing ? JSON.stringify(pricing) : null;
                    }
                    await model.updateItem(store, row.order_item_id, data, schema);
                }
                if (deleting) {
                    const result = await model.deleteEmpty(store, sources);
                    if (result.deleted !== sources.length)
                        throw new BusinessError(
                            'Produk asal masih dipakai. Seluruh migrasi dibatalkan.'
                        );
                }
                return {
                    _orders: [...orders],
                    migrated: items.length,
                    order_id: [...orders][0] ?? null,
                    deleted: deleting ? sources.length : 0,
                };
            }
        )(req, res, next);
    },
};

module.exports = ProductMigrationController;
