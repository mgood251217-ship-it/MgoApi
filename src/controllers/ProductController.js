const asyncHandler = require('../middleware/asyncHandler');
const db = require('../config/db');
const Schema = require('../models/Schema');
const productModel = require('../models/Product');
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
const { productUnitType, productStockValue } = require('../utils/productStock');
const { productPriceValues } = require('../utils/productPrices');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const BusinessError = require('../utils/BusinessError');

const integer = (value, fallback = 0) => {
    if (!['number', 'string'].includes(typeof value) || !/^-?\d+$/.test(String(value)))
        return fallback;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : fallback;
};

const positive = (value) => Math.max(0, integer(value));

const reply = (data = [], message = 'Success') => ({ success: true, message, data });

function catalog(req) {
    const schema = new Schema(db);
    return {
        store: req.user.store_id,
        schema,
        variants: new ProductVariantController(db, schema),
        tiers: new ProductPriceTierController(db, schema),
        finishing: new ProductFinishingController(db, schema),
        packages: new ProductFinishingPriceController(db, schema),
        laser: new ProductLaserConversionController(db, schema),
        bundles: new ProductBundleController(db, schema),
    };
}

const endpoint = (handler) =>
    asyncHandler(async (req, res) => {
        try {
            const result = await handler(req, catalog(req));
            sendMgoNotificationHeaders(res, req.user.store_id);
            return res.json(result);
        } catch (e) {
            if (!e.business) throw e;
            sendMgoNotificationHeaders(res, req.user.store_id);
            return res.json({ success: false, message: e.message, data: [] });
        }
    });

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
    const prices = await new GlobalFinishing(db, context.schema).pricesForFinishings(
        rows.map((row) => row.finishing_id),
        context.store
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
        (await new ProductPromotion(db, context.schema).rulesForProducts(context.store, ids)).map(
            (row) => [String(row.product_id), row]
        )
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

const index = endpoint(async (req) =>
    reply(await clientProductUnits(await productModel.getProductByStoreId(req.user.store_id), req))
);
const getProductByCategory = endpoint(async (req) =>
    reply(
        await clientProductUnits(
            await productModel.getProductByCategoryId(
                req.query.category_id || '',
                req.user.store_id
            ),
            req
        ),
        'Products retrieved successfully.'
    )
);
const getCategory = endpoint(async (req) =>
    reply(
        await productModel.getCategoryByStoreId(req.user.store_id),
        'Categories retrieved successfully.'
    )
);
const getFinishing = endpoint(async (req, context) =>
    reply(
        await clientFinishingUnits(
            await productModel.getFinishingByStoreId(context.store),
            req,
            context
        ),
        'Finishings retrieved successfully.'
    )
);
const getFinishingByCategory = endpoint(async (req, context) => {
    const product = positive(req.query.product_id);
    const rows = product
        ? await context.finishing.getByProduct(
              context.store,
              product,
              positive(req.query.order_item_id)
          )
        : await productModel.getFinishingByCategoryId(req.query.category_id || '', context.store);
    return reply(
        await clientFinishingUnits(rows, req, context),
        product ? 'Finishings retrieved successfully.' : 'Products retrieved successfully.'
    );
});
const getProductFinishingPrices = endpoint(async (req, context) =>
    reply(
        (
            await context.packages.getByStore(context.store, positive(req.query.category_id), false)
        ).map((row) => ({ ...row, active: 1 })),
        'Harga paket'
    )
);
const getProductLaserConversions = endpoint(async (req, context) => {
    let rows = await context.laser.getByStore(context.store);
    const category = integer(req.query.category_id);
    if (category) rows = rows.filter((row) => Number(row.category_id) === category);
    return reply(rows, 'Varian print laser');
});
const getProductBundles = endpoint(async (req, context) =>
    reply(await context.bundles.getCatalog(context.store), 'Paket gabungan produk')
);
const getProductVariants = endpoint(async (req, context) => {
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
});
const getProductByPagination = endpoint(async (req, context) => {
    const page = Math.max(1, integer(req.query.page, 1)),
        limit = Math.max(1, integer(req.query.limit, 25)),
        category = positive(req.query.category_id);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '',
        withVariants = await context.variants.isAvailable();
    const rows = await productModel.getProductByPagination(
        context.store,
        page,
        search,
        limit,
        category,
        withVariants
    );
    const total = await productModel.countProducts(context.store, search, category, withVariants);
    return reply({
        data: await clientProductUnits(await addProductDetails(rows, context), req),
        total_pages: Math.ceil(total / limit),
        total,
    });
});
const searchOrderProducts = endpoint(async (req, context) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (Buffer.byteLength(search) < 2) return reply([], 'Hasil pencarian produk');
    const rows = await clientProductUnits(
        await productModel.getProductByPagination(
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
});

function requestData(req) {
    const body = req.body || {},
        data = {
            id: body.product_id || 0,
            finishing_id: body.finishing_id || 0,
            store_id: req.user.store_id,
            category_id: body.category_id || 0,
            name: body.name || '',
            price: body.price ?? '',
            unit: body.unit_type || '',
        };
    if (Object.hasOwn(body, 'track_stock')) data.track_stock = body.track_stock;
    if (
        !data.name ||
        !['string', 'number'].includes(typeof data.price) ||
        !String(data.price).trim() ||
        !data.unit
    )
        throw new BusinessError('Validasi gagal: Nama, harga, dan satuan harus diisi.');
    const prices = productPriceValues({ price: data.price });
    if (!prices)
        throw new BusinessError(
            'Harga harus berupa angka positif atau nol, maksimal 13 digit dan 2 angka desimal.'
        );
    data.price = prices[0];
    return data;
}

function write(modelMethod, module, message, failed) {
    return endpoint(async (req) => {
        const data = requestData(req);
        if (!(await productModel[modelMethod](data))) throw new BusinessError(failed);
        updateStoreCache(data.store_id, module);
        return reply([], message);
    });
}

const createProduct = write(
    'createProduct',
    'products',
    'Produk berhasil ditambahkan.',
    'Gagal menambahkan produk.'
);
const updateProduct = write(
    'updateProduct',
    'products',
    'Produk berhasil diperbarui.',
    'Gagal memperbarui produk.'
);
const createFinishing = write(
    'createFinishing',
    'finishings',
    'Finishing berhasil ditambahkan.',
    'Gagal menambahkan finishing.'
);
const updateFinishing = write(
    'updateFinishing',
    'finishings',
    'Finishing berhasil diperbarui.',
    'Gagal memperbarui finishing.'
);
const deleteProduct = endpoint(async (req) => {
    const id = req.body.product_id || 0;
    if (!id) throw new BusinessError('ID produk tidak ditemukan.');
    if (!(await productModel.deleteProductById({ id, store_id: req.user.store_id })))
        throw new BusinessError('Gagal menghapus produk.');
    updateStoreCache(req.user.store_id, 'products');
    return reply([], 'Produk berhasil dihapus.');
});
const deleteFinishing = endpoint(async (req) => {
    const id = positive(req.body.finishing_id);
    if (!id) throw new BusinessError('ID finishing tidak ditemukan.');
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
});

function stock(finishing) {
    return endpoint(async (req) => {
        const id = req.body[finishing ? 'finishing_id' : 'product_id'] || 0,
            quantity = productStockValue(req.body.quantity ?? 0);
        if (quantity === null)
            throw new BusinessError(
                'Stok harus berupa angka, maksimal 11 digit dan 4 angka desimal.'
            );
        if (!id)
            throw new BusinessError(
                finishing ? 'ID finishing tidak ditemukan.' : 'ID produk tidak ditemukan.'
            );
        if (
            !(await productModel[finishing ? 'updateStockFinishing' : 'updateStock'](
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

const updateStock = stock(false),
    updateStockFinishing = stock(true);
module.exports = {
    index,
    getProductByCategory,
    getCategory,
    getFinishing,
    getFinishingByCategory,
    getProductFinishingPrices,
    getProductLaserConversions,
    getProductVariants,
    getProductBundles,
    getProductByPagination,
    searchOrderProducts,
    createProduct,
    updateProduct,
    deleteProduct,
    createFinishing,
    updateFinishing,
    deleteFinishing,
    updateStock,
    updateStockFinishing,
};
