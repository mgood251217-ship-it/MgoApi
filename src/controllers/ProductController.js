const ProductRequest = require('../requests/ProductRequest');
const { integer, positive } = ProductRequest;

const db = require('../config/db');
const Schema = require('../models/Schema');
const Product = require('../models/Product');
const globalProducts = require('../models/GlobalProduct');
const GlobalFinishing = require('../models/GlobalFinishing');
const ProductPromotion = require('../models/ProductPromotion');
const ProductVariantController = require('./ProductVariantController');
const ProductPriceTierController = require('./ProductPriceTierController');
const ProductFinishingController = require('./ProductFinishingController');
const ProductFinishingPriceController = require('./ProductFinishingPriceController');
const ProductLaserConversionController = require('./ProductLaserConversionController');
const ProductBundleController = require('./ProductBundleController');
const finishingMigration = require('./FinishingMigrationController');
const { productUnitType } = require('../utils/productStock');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const BusinessError = require('../utils/BusinessError');

const reply = (data = [], message = 'Success') => ({
    success: true,
    message,
    data,
});

function catalog(req) {
    const schema = Schema;
    return {
        store: req.user.store_id,
        schema,
        variants: ProductVariantController.create(db, schema),
        tiers: ProductPriceTierController.create(db, schema),
        finishing: ProductFinishingController.create(db, schema),
        packages: ProductFinishingPriceController.create(db, schema),
        laser: ProductLaserConversionController.create(db, schema),
        bundles: ProductBundleController.create(db, schema),
    };
}

const endpoint = (handler) => async (req, res) => {
    try {
        const result = await handler(req, catalog(req));
        sendMgoNotificationHeaders(res, req.user.store_id);
        return res.json(result);
    } catch (e) {
        if (!e.business) throw e;
        sendMgoNotificationHeaders(res, req.user.store_id);
        return res.json({ success: false, message: e.message, data: [] });
    }
};

async function clientProductUnits(products, req) {
    const prices = await globalProducts.pricesForProducts(
        products.map((row) => row.product_id),
        req.user.store_id
    );
    const byId = new Map(prices.map((row) => [String(row.product_id), row]));
    const schema = integer(req.query.unit_schema);
    return products.map((row) => {
        const price = byId.get(String(row.product_id));
        let unit = row.unit_type;
        if (schema < 2 && unit === 'KG') unit = 'PCS';
        if (schema < 3) unit = productUnitType({ unit_type: unit });
        return {
            ...row,
            unit_type: unit,
            reasonable_price: price?.reasonable_price ?? 0,
            failed_price: price?.failed_price ?? 0,
        };
    });
}

async function clientFinishingUnits(rows, req, context) {
    const prices = await GlobalFinishing.pricesForFinishings(
        rows.map((row) => row.finishing_id),
        context.store,
        context.schema
    );
    const byId = new Map(prices.map((row) => [String(row.finishing_id), row]));
    return rows.map((row) => ({
        ...row,
        reasonable_price: byId.get(String(row.finishing_id))?.reasonable_price ?? 0,
        failed_price: byId.get(String(row.finishing_id))?.failed_price ?? 0,
        unit_type: integer(req.query.unit_schema) < 4 ? productUnitType(row) : row.unit_type,
    }));
}

const groupBy = (rows, field) =>
    rows.reduce((groups, row) => {
        (groups[row[field]] ||= []).push(row);
        return groups;
    }, {});

async function addProductDetails(rows, context) {
    const ids = rows.map((row) => row.product_id);
    const variants = (await context.variants.isAvailable())
        ? await context.schema.counts('product_variants', context.store, ids)
        : {};
    const tiers = groupBy(await context.tiers.rulesForProducts(context.store, ids), 'product_id');
    const promotions = new Map(
        (await ProductPromotion.rulesForProducts(context.store, ids, context.schema)).map((row) => [
            String(row.product_id),
            row,
        ])
    );
    const packages = await context.packages.countsForProducts(context.store, ids),
        lasers = await context.laser.countsForProducts(context.store, ids),
        bundles = await context.bundles.countsForProducts(context.store, ids);
    return rows.map((row) => ({
        ...row,
        variant_count: variants[row.product_id] || 0,
        price_tiers: tiers[row.product_id] || [],
        promotion:
            ProductPromotion.eligible(row) && !ProductPriceTierController.isWeightMaterial(row)
                ? promotions.get(String(row.product_id)) || null
                : null,
        package_count: packages[row.product_id] || 0,
        laser_conversion_count: lasers[row.product_id] || 0,
        has_bundle: !!bundles[row.product_id],
    }));
}

function write(modelMethod, module, message, failed) {
    return endpoint(async (req) => {
        const data = ProductRequest.validate(req);
        if (!(await Product[modelMethod](data))) throw new BusinessError(failed);
        updateStoreCache(data.store_id, module);
        return reply([], message);
    });
}

function stock(finishing) {
    return endpoint(async (req) => {
        const { id, quantity } = ProductRequest.stock(req, finishing);
        if (
            !(await Product[finishing ? 'updateStockFinishing' : 'updateStock'](
                id,
                quantity,
                req.user.store_id
            ))
        )
            throw new BusinessError('Gagal memperbarui stok.');
        updateStoreCache(req.user.store_id, finishing ? 'finishings' : 'products');
        return reply([], 'Stok berhasil diperbarui.');
    });
}

const ProductController = {
    async getProductByCategory(req, res, next) {
        return endpoint(async (req) =>
            reply(
                await clientProductUnits(
                    await Product.getProductByCategoryId(
                        req.query.category_id || '',
                        req.user.store_id
                    ),
                    req
                ),
                'Products retrieved successfully.'
            )
        )(req, res, next);
    },
    async getProductById(req, res, next) {
        return endpoint(async (req) => {
            const id = positive(req.query.product_id);
            if (!id) throw new BusinessError('ID produk tidak ditemukan.');
            const product = await Product.getProductById(id, req.user.store_id);
            if (!product) throw new BusinessError('Produk tidak ditemukan.');
            const [item] = await clientProductUnits([product], req);
            return reply(item, 'Produk berhasil diambil.');
        })(req, res, next);
    },
    async getCategory(req, res, next) {
        return endpoint(async (req) =>
            reply(
                await Product.getCategoryByStoreId(req.user.store_id),
                'Categories retrieved successfully.'
            )
        )(req, res, next);
    },
    async getFinishing(req, res, next) {
        return endpoint(async (req, context) =>
            reply(
                await clientFinishingUnits(
                    await Product.getFinishingByStoreId(context.store),
                    req,
                    context
                ),
                'Finishings retrieved successfully.'
            )
        )(req, res, next);
    },
    async getFinishingByCategory(req, res, next) {
        return endpoint(async (req, context) => {
            const product = positive(req.query.product_id);
            const rows = product
                ? await context.finishing.getByProduct(
                      context.store,
                      product,
                      positive(req.query.order_item_id)
                  )
                : await Product.getFinishingByCategoryId(
                      req.query.category_id || '',
                      context.store
                  );
            return reply(
                await clientFinishingUnits(rows, req, context),
                product ? 'Finishings retrieved successfully.' : 'Products retrieved successfully.'
            );
        })(req, res, next);
    },
    async getProductFinishingPrices(req, res, next) {
        return endpoint(async (req, context) =>
            reply(
                (
                    await context.packages.getByStore(
                        context.store,
                        positive(req.query.category_id),
                        false
                    )
                ).map((row) => ({ ...row, active: 1 })),
                'Harga paket'
            )
        )(req, res, next);
    },
    async getProductLaserConversions(req, res, next) {
        return endpoint(async (req, context) => {
            let rows = await context.laser.getByStore(context.store);
            const category = integer(req.query.category_id);
            if (category) rows = rows.filter((row) => Number(row.category_id) === category);
            return reply(rows, 'Varian print laser');
        })(req, res, next);
    },
    async getProductVariants(req, res, next) {
        return endpoint(async (req, context) => {
            const product = integer(req.query.product_id),
                tiers = groupBy(
                    await context.tiers.rulesForVariants(context.store, product),
                    'product_variant_id'
                );
            return reply(
                (await context.variants.getByProduct(context.store, product)).map((row) => ({
                    ...row,
                    price_tiers: tiers[row.id] || [],
                })),
                'Varian produk'
            );
        })(req, res, next);
    },
    async getProductBundles(req, res, next) {
        return endpoint(async (req, context) =>
            reply(await context.bundles.getCatalog(context.store), 'Paket gabungan produk')
        )(req, res, next);
    },
    async getProductByPagination(req, res, next) {
        return endpoint(async (req, context) => {
            const { page, limit, category, search } = ProductRequest.pagination(req);
            const withVariants = await context.variants.isAvailable();
            const rows = await Product.getProductByPagination(
                context.store,
                page,
                search,
                limit,
                category,
                withVariants
            );
            const total = await Product.countProducts(
                context.store,
                search,
                category,
                withVariants
            );
            return reply({
                data: await clientProductUnits(await addProductDetails(rows, context), req),
                total_pages: Math.ceil(total / limit),
                total,
            });
        })(req, res, next);
    },
    async searchOrderProducts(req, res, next) {
        return endpoint(async (req, context) => {
            const search = ProductRequest.search(req);
            if (Buffer.byteLength(search) < 2) return reply([], 'Hasil pencarian produk');
            const rows = await clientProductUnits(
                await Product.getProductByPagination(
                    context.store,
                    1,
                    search,
                    10,
                    0,
                    await context.variants.isAvailable()
                ),
                req
            );
            const variants = await context.variants.getByProducts(
                    context.store,
                    rows.map((row) => row.product_id)
                ),
                words = search.split(/\s+/u),
                results = [];
            for (const product of rows) {
                for (const variant of variants[product.product_id] || [null]) {
                    const text = (
                        product.name +
                        ' ' +
                        Object.values(variant?.options || {}).join(' ')
                    ).toLowerCase();
                    if (!words.every((word) => text.includes(word.toLowerCase()))) continue;
                    results.push({
                        product,
                        variant: variant
                            ? {
                                  id: variant.id,
                                  options: variant.options,
                                  label: variant.label,
                                  price: variant.price,
                              }
                            : null,
                    });
                    if (results.length === 10) return reply(results, 'Hasil pencarian produk');
                }
            }
            return reply(results, 'Hasil pencarian produk');
        })(req, res, next);
    },
    async createProduct(req, res, next) {
        return write(
            'createProduct',
            'products',
            'Produk berhasil ditambahkan.',
            'Gagal menambahkan produk.'
        )(req, res, next);
    },
    async updateProduct(req, res, next) {
        return write(
            'updateProduct',
            'products',
            'Produk berhasil diperbarui.',
            'Gagal memperbarui produk.'
        )(req, res, next);
    },
    async deleteProduct(req, res, next) {
        return endpoint(async (req) => {
            const id = ProductRequest.productId(req);
            if (!(await Product.deleteProductById({ id, store_id: req.user.store_id })))
                throw new BusinessError('Gagal menghapus produk.');
            updateStoreCache(req.user.store_id, 'products');
            return reply([], 'Produk berhasil dihapus.');
        })(req, res, next);
    },
    async createFinishing(req, res, next) {
        return write(
            'createFinishing',
            'finishings',
            'Finishing berhasil ditambahkan.',
            'Gagal menambahkan finishing.'
        )(req, res, next);
    },
    async updateFinishing(req, res, next) {
        return write(
            'updateFinishing',
            'finishings',
            'Finishing berhasil diperbarui.',
            'Gagal memperbarui finishing.'
        )(req, res, next);
    },
    async deleteFinishing(req, res, next) {
        return endpoint(async (req) => {
            const id = ProductRequest.finishingId(req);
            try {
                await finishingMigration.delete(req.user.store_id, id);
            } catch (e) {
                if (e.business) throw e;
                console.error('Delete finishing:', e.code || e.name);
                throw new BusinessError(
                    'Finishing belum dapat dihapus. Periksa referensinya terlebih dahulu.'
                );
            }
            updateStoreCache(req.user.store_id, 'finishings');
            return reply([], 'Finishing berhasil dihapus.');
        })(req, res, next);
    },
    async updateStock(req, res, next) {
        return stock(false)(req, res, next);
    },
    async updateStockFinishing(req, res, next) {
        return stock(true)(req, res, next);
    },
};

module.exports = ProductController;
