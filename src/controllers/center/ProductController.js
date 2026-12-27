const { read, lookup, write, Input } = require('./CatalogContext');
const Model = require('../../models/center/Product');
const Variant = require('../ProductVariantController');
const Finishings = require('../../models/ProductFinishing');
const ProductFinishingController = require('../ProductFinishingController');
const GlobalFinishing = require('../../models/GlobalFinishing');
const Laser = require('../ProductLaserConversionController');
const Notification = require('../NotificationController');
const { saveStockTracking, productStockValue } = require('../../utils/productStock');
const BusinessError = require('../../utils/BusinessError');
const Stores = require('../../models/center/Store');
const dbPool = require('../../config/db');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
const publish = require('../../utils/centerCache');
const { dateTime } = require('../../utils/orderValues');
const modules = [
    'products',
    'categories',
    'finishings',
    'product_finishings',
    'product_variants',
    'product_finishing_prices',
    'product_laser_conversion',
    'product_price_tiers',
    'product_bundles',
    'orders',
    'notifications',
];
const index = read(async ({ req, db, schema, stores, store }) => {
    const model = Model,
        search = Input.text(req.query.search),
        page = Input.id(req.query.page || 1),
        limit = Input.id(req.query.limit || 25);
    if (limit > 1000) throw new BusinessError('Maksimal 1.000 produk per halaman.');
    const categories = store ? await model.categories(store, db) : [],
        category = Number(req.query.category_id) || 0,
        categoryId = categories.some((c) => Number(c.category_id) === category) ? category : 0;
    const all = store ? await model.products(store, db) : [],
        counts = store ? await model.productCounts(store, db) : [],
        matches = store ? await model.searchIds(store, search, db, schema) : null;
    const migrationProducts = all.map((p) => ({
        ...p,
        variant_count: Number(
            counts.find((c) => Number(c.product_id) === Number(p.product_id))?.variant_count || 0
        ),
    }));
    const filtered = migrationProducts
        .filter(
            (p) =>
                (!categoryId || Number(p.category_id) === categoryId) &&
                (!matches || matches.includes(Number(p.product_id)))
        )
        .sort((a, b) => Number(b.product_id) - Number(a.product_id));
    const products = filtered.slice((page - 1) * limit, page * limit),
        global = store
            ? await model.globalProducts(
                  store,
                  products.map((p) => p.product_id),
                  db,
                  schema
              )
            : [];
    for (const p of products) {
        p.order_item_count = Number(
            counts.find((c) => Number(c.product_id) === Number(p.product_id))?.order_item_count || 0
        );
        p.global_product =
            global.find((g) => Number(g.product_id) === Number(p.product_id)) || null;
    }
    const allFinishings = store ? await model.finishings(store, db) : [],
        usage = store ? await model.finishingUsage(store, db) : [],
        finishings = allFinishings
            .filter(
                (f) =>
                    (!categoryId || Number(f.category_id) === categoryId) &&
                    f.name.toUpperCase().includes(search.toUpperCase())
            )
            .sort((a, b) => Number(b.finishing_id) - Number(a.finishing_id));
    const prices = store
        ? await GlobalFinishing.pricesForFinishings(
              finishings.map((f) => f.finishing_id),
              store,
              db,
              schema
          )
        : [];
    for (const f of finishings) {
        f.order_item_count = usage
            .filter((u) => Laser.finishingIds(u.finishing).includes(Number(f.finishing_id)))
            .reduce((n, u) => n + Number(u.item_count), 0);
        f.global_finishing =
            prices.find((p) => Number(p.finishing_id) === Number(f.finishing_id)) || null;
    }
    return {
        stores,
        current_store_id: store || null,
        categories,
        current_category_id: categoryId,
        products,
        finishings,
        migration_products: migrationProducts,
        migration_finishings: allFinishings,
        current_page: page,
        total_pages: Math.ceil(filtered.length / limit),
        total_items: filtered.length,
        search,
        limit,
        finishing_settings_ready: await schema.has('products', 'finishing_ids'),
        product_finishing_links: all.flatMap((p) =>
            Finishings.ids(p.finishing_ids ?? '[]').map((id) => ({
                product_id: Number(p.product_id),
                finishing_id: id,
            }))
        ),
        global_products_ready: await schema.has('global_products'),
        global_failure_prices_ready: await schema.has('global_products', 'failed_price'),
        global_finishings_ready: await schema.has('global_finishings'),
    };
});
function save(table, editing = false) {
    return write(
        editing ? [table, 'orders'] : [table, ...(table === 'products' ? ['notifications'] : [])],
        async ({ req, db, schema, store, input }) => {
            const model = Model,
                id = editing ? Input.id(req.params.id) : 0;
            if (editing) await model.find(table, store, id, true, db);
            const category = input.category_id ? Input.id(input.category_id) : null;
            if (category) await model.find('categories', store, category, true, db);
            const unit = Input.text(input.unit_type || 'PCS');
            if (!['~', 'PCS', 'M', 'M2', 'CM', 'CM2', 'MENIT', 'KG'].includes(unit))
                throw new BusinessError('Satuan tidak valid.');
            const stock = productStockValue(input.stock ?? 0);
            if (stock === null) throw new BusinessError('Stok tidak valid.');
            const data = {
                store_id: store,
                category_id: category,
                name: Input.name(input.name),
                price: Input.decimal(input.price ?? 0),
                stock,
                unit_type: unit,
            };
            const saved = editing ? id : await model.insert(table, data, db, schema);
            if (editing) await model.update(table, id, data, db, schema);
            await saveStockTracking(db, schema, table, saved, input);
            if (!editing && table === 'products') {
                await model.history(saved, req.administrator.administrator_id, db, schema);
                await new Notification(db, schema).centerChanged(
                    'PRODUCT_CREATE',
                    store,
                    req.administrator.administrator_id,
                    { product_id: saved }
                );
            }
            return { id: saved };
        }
    );
}
const addCategory = write(['categories'], async ({ db, schema, store, input }) => {
    const model = Model,
        name = Input.name(input.name);
    if (await model.matching('categories', store, { name }, db))
        throw new BusinessError('Nama kategori sudah ada.');
    return {
        id: await model.insert(
            'categories',
            {
                store_id: store,
                name,
                created_at: dateTime(),
                updated_at: dateTime(),
            },
            db,
            schema
        ),
    };
});
const deleteCategory = write(['categories'], async ({ db, store, req }) => {
    await Model.deleteCategory(store, Input.id(req.params.id), db);
});
const bulkDelete = write(modules, async ({ db, store, input }) =>
    Model.deleteEmpty(store, Input.ids(input.product_ids), db)
);
const remove = write(modules, async ({ db, store, req }) => {
    const result = await Model.deleteEmpty(store, [Input.id(req.params.id)], db);
    if (result.skipped)
        throw new BusinessError('Produk masih memiliki item order. Migrasikan terlebih dahulu.');
    return result;
});
const bulkCategory = write(modules, async ({ db, store, input }) => ({
    changed: await Model.changeCategory(
        store,
        Input.ids(input.product_ids),
        Input.id(input.category_id),
        db
    ),
}));
const saveFinishings = write(modules, async ({ db, model, schema, store, input, req }) => {
    const product = Input.id(req.params.id ?? input.product_id),
        ids = Input.ids(input.finishing_ids ?? []);
    if (!(await schema.has('products', 'finishing_ids')))
        throw new BusinessError('Pengaturan finishing produk belum tersedia.');
    await model.find('products', store, product, true, db);
    if ((await Finishings.finishingsByIds(store, ids, db)).length !== ids.length)
        throw new BusinessError('Pilih finishing dari toko yang sama.');
    await model.productFinishings(product, ids, db);
});
const refresh = asyncHandler(async (req, res) => {
    const all = req.body.scope === 'all';
    if (all && req.administrator.access !== 'ALL') {
        const error = new BusinessError('Update cache semua cabang hanya untuk akses ALL.');
        error.status = 403;
        throw error;
    }
    const stores = await new Stores(dbPool).visible(req.administrator.access);
    const ids = all
        ? stores.map((s) => Number(s.store_id))
        : [req.centerStore ?? Input.id(req.body.store_id)];
    if (!ids.length || ids.some((id) => !stores.some((s) => Number(s.store_id) === id)))
        throw new BusinessError('Toko tidak tersedia.');
    return success(res, {
        stores: ids.length,
        cache_updated: await publish(ids, [
            ...modules,
            'store_data',
            'store_names',
            'production_components',
        ]),
    });
});
function catalogOptions(table) {
    return lookup(async ({ req, model, store }) => {
        const category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
        if (category) await model.lookupCategory(store, category, db);
        return model.catalogByCategory(table, store, category, db);
    });
}
const finishingOptions = lookup(async ({ req, db, schema, model, store }) => {
    const product = Input.id(req.query.product_id || 0, 'Produk tidak valid.', 0);
    if (product) {
        await model.lookupProduct(store, product, db);
        const item = Input.id(req.query.order_item_id || 0, 'Item tidak valid.', 0);
        return new ProductFinishingController(db, schema).getByProduct(store, product, item);
    }
    const category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
    if (category) await model.lookupCategory(store, category, db);
    return model.catalogByCategory('finishings', store, category, db);
});
module.exports = {
    categories: catalogOptions('categories'),
    productOptions: catalogOptions('products'),
    finishingOptions,
    index,
    create: save('products'),
    update: save('products', true),
    createFinishing: save('finishings'),
    updateFinishing: save('finishings', true),
    addCategory,
    deleteCategory,
    bulkDelete,
    delete: remove,
    bulkCategory,
    saveFinishings,
    refresh,
    modules,
};
