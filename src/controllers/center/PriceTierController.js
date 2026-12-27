const CatalogContext = require('./CatalogContext');
const Input = require('../../requests/center/PricingRequest');
const Model = require('../../models/center/Pricing');
const Tiers = require('../ProductPriceTierController');
const Variants = require('../ProductVariantController');
const Promotions = require('../../models/ProductPromotion');
const BusinessError = require('../../utils/BusinessError');

const PriceTierController = {
    async index(req, res, next) {
        return CatalogContext.read(async ({ req, db, schema, stores, store }) => {
            const model = Model,
                core = Tiers.create(db, schema),
                variantsCore = Variants.create(db, schema),
                ready = await core.isAvailable(),
                variantReady =
                    (await schema.has('product_variant_price_tiers')) &&
                    (await variantsCore.isAvailable());
            const products = store
                    ? (await model.products(store)).filter((p) => p.category != null)
                    : [],
                categories = store ? await model.catalogByCategory('categories', store, 0) : [];
            let selected = Input.id(req.query.product_id || 0, 'Produk tidak valid.', 0),
                product = products.find((p) => Number(p.product_id) === selected) || null;
            let category = Input.id(
                req.query.category_id ?? product?.category_id ?? 0,
                'Kategori tidak valid.',
                0
            );
            if (!categories.some((c) => Number(c.category_id) === category)) category = 0;
            if (!product || (category && Number(product.category_id) !== category)) {
                selected = 0;
                product = null;
            }
            const all =
                store && ready
                    ? await variantsCore.getByProducts(
                          store,
                          products.map((p) => p.product_id)
                      )
                    : {};
            const variantsByProduct = Object.fromEntries(
                Object.entries(all).map(([id, rows]) => [
                    id,
                    rows.map((v) => ({ id: v.id, price: v.price, label: v.label })),
                ])
            );
            const variants = variantsByProduct[selected] || [],
                variantId = Input.id(
                    req.query.product_variant_id || variants[0]?.id || 0,
                    'Varian tidak valid.',
                    0
                ),
                variant = variants.find((v) => Number(v.id) === variantId) || null,
                groups = {};
            if (store && ready)
                for (const row of [
                    ...(await model.rulesListing(store, false, schema)),
                    ...(variantReady ? await model.rulesListing(store, true, schema) : []),
                ]) {
                    if (row.options_json)
                        row.variant_label = Object.values(JSON.parse(row.options_json)).join(' / ');
                    else if (Number(row.product_variant_id))
                        row.variant_label = 'Varian #' + row.product_variant_id + ' tidak tersedia';
                    (groups[row.product_id + ':' + row.product_variant_id] ||= []).push(row);
                }
            const promotions =
                store && ready
                    ? Object.fromEntries(
                          (
                              await Promotions.rulesForProducts(
                                  store,
                                  products.map((p) => p.product_id),
                                  schema
                              )
                          ).map((r) => [r.product_id, r])
                      )
                    : {};
            return {
                stores,
                store,
                category,
                categories,
                selected,
                ready,
                products,
                product,
                rules: store && ready ? await core.rules(store, selected, variantId) : [],
                groups,
                variantReady,
                variantId,
                variants,
                variant,
                variantMissing: variantId > 0 && !variant,
                variantsByProduct,
                promotions,
            };
        })(req, res, next);
    },
    async save(req, res, next) {
        return CatalogContext.write(['product_price_tiers'], async ({ db, schema, store, input }) => {
            const model = Model,
                core = Tiers.create(db, schema),
                command = Input.command(input),
                product = Input.id(input.product_id),
                variant = Input.id(input.product_variant_id || 0, 'Varian tidak valid.', 0);
            if (
                !(await core.isAvailable()) ||
                (variant &&
                    (!(await schema.has('product_variant_price_tiers')) ||
                        !(await Variants.create(db, schema).isAvailable())))
            )
                throw new BusinessError('Pengaturan harga bertingkat belum tersedia.');
            const current = await model.find('products', store, product, false);
            let rows = [];
            if (command === 'save') {
                if (!current) throw new BusinessError('Produk tidak ditemukan pada toko ini.');
                const catalog = (await model.products(store)).find(
                    (p) => Number(p.product_id) === product && p.category != null
                );
                if (variant) {
                    const v = await model.find('product_variants', store, variant, true);
                    if (Number(v.product_id) !== product)
                        throw new BusinessError('Varian tidak sesuai dengan produk.');
                }
                const measure = catalog ? Tiers.measure(catalog) : null;
                if (!measure)
                    throw new BusinessError(
                        'Pilih produk dengan perhitungan jumlah PCS atau luas M/CM.'
                    );
                rows = Input.tiers(input, measure);
            }
            await model.replaceTiers(store, product, variant, rows, schema);
            return {
                product_id: product,
                product_variant_id: variant,
                count: rows.length,
            };
        })(req, res, next);
    },
};

module.exports = PriceTierController;
