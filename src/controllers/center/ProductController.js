const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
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

function save(table, editing = false) {
    return CatalogContext.write(
        editing ? [table, 'orders'] : [table, ...(table === 'products' ? ['notifications'] : [])],
        async ({ req, db, schema, store, input }) => {
            const model = Model,
                id = editing ? Input.id(req.params.id) : 0;
            if (editing) await model.find(table, store, id, true);
            const category = input.category_id ? Input.id(input.category_id) : null;
            if (category) await model.find('categories', store, category, true);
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
            const saved = editing ? id : await model.insert(table, data, schema);
            if (editing) await model.update(table, id, data, schema);
            await saveStockTracking(db, schema, table, saved, input);
            if (!editing && table === 'products') {
                await model.history(saved, req.administrator.administrator_id, schema);
                await Notification.create(db, schema).centerChanged(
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

function catalogOptions(table) {
    return CatalogContext.lookup(async ({ req, model, store }) => {
        const category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
        if (category) await model.lookupCategory(store, category);
        return model.catalogByCategory(table, store, category);
    });
}

const ProductController = {
    async categories(req, res, next) {
        return catalogOptions('categories')(req, res, next);
    },
    async productOptions(req, res, next) {
        return catalogOptions('products')(req, res, next);
    },
    async finishingOptions(req, res, next) {
        return CatalogContext.lookup(async ({ req, db, schema, model, store }) => {
            const product = Input.id(req.query.product_id || 0, 'Produk tidak valid.', 0);
            if (product) {
                await model.lookupProduct(store, product);
                const item = Input.id(req.query.order_item_id || 0, 'Item tidak valid.', 0);
                return ProductFinishingController.create(db, schema).getByProduct(
                    store,
                    product,
                    item
                );
            }
            const category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
            if (category) await model.lookupCategory(store, category);
            return model.catalogByCategory('finishings', store, category);
        })(req, res, next);
    },
    async index(req, res, next) {
        return CatalogContext.read(async ({ req, db, schema, stores, store }) => {
            const model = Model,
                search = Input.text(req.query.search),
                page = Input.id(req.query.page || 1),
                limit = Input.id(req.query.limit || 25);
            if (limit > 1000) throw new BusinessError('Maksimal 1.000 produk per halaman.');
            const categories = store ? await model.categories(store) : [],
                category = Number(req.query.category_id) || 0,
                categoryId = categories.some((c) => Number(c.category_id) === category)
                    ? category
                    : 0;
            const all = store ? await model.products(store) : [],
                counts = store ? await model.productCounts(store) : [],
                matches = store ? await model.searchIds(store, search, schema) : null;
            const migrationProducts = all.map((p) => ({
                ...p,
                variant_count: Number(
                    counts.find((c) => Number(c.product_id) === Number(p.product_id))
                        ?.variant_count || 0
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
                          schema
                      )
                    : [];
            for (const p of products) {
                p.order_item_count = Number(
                    counts.find((c) => Number(c.product_id) === Number(p.product_id))
                        ?.order_item_count || 0
                );
                p.global_product =
                    global.find((g) => Number(g.product_id) === Number(p.product_id)) || null;
            }
            const allFinishings = store ? await model.finishings(store) : [],
                usage = store ? await model.finishingUsage(store) : [],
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
        })(req, res, next);
    },
    async create(req, res, next) {
        return save('products')(req, res, next);
    },
    async update(req, res, next) {
        return save('products', true)(req, res, next);
    },
    async createFinishing(req, res, next) {
        return save('finishings')(req, res, next);
    },
    async updateFinishing(req, res, next) {
        return save('finishings', true)(req, res, next);
    },
    async addCategory(req, res, next) {
        return CatalogContext.write(['categories'], async ({ db, schema, store, input }) => {
            const model = Model,
                name = Input.name(input.name);
            if (await model.matching('categories', store, { name }))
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
                    schema
                ),
            };
        })(req, res, next);
    },
    async deleteCategory(req, res, next) {
        return CatalogContext.write(['categories'], async ({ db, store, req }) => {
            await Model.deleteCategory(store, Input.id(req.params.id));
        })(req, res, next);
    },
    async bulkDelete(req, res, next) {
        return CatalogContext.write(modules, async ({ db, store, input }) =>
            Model.deleteEmpty(store, Input.ids(input.product_ids))
        )(req, res, next);
    },
    async delete(req, res, next) {
        return CatalogContext.write(modules, async ({ db, store, req }) => {
            const result = await Model.deleteEmpty(store, [Input.id(req.params.id)]);
            if (result.skipped)
                throw new BusinessError(
                    'Produk masih memiliki item order. Migrasikan terlebih dahulu.'
                );
            return result;
        })(req, res, next);
    },
    async bulkCategory(req, res, next) {
        return CatalogContext.write(modules, async ({ db, store, input }) => ({
            changed: await Model.changeCategory(
                store,
                Input.ids(input.product_ids),
                Input.id(input.category_id)
            ),
        }))(req, res, next);
    },
    async saveFinishings(req, res, next) {
        return CatalogContext.write(modules, async ({ db, model, schema, store, input, req }) => {
            const product = Input.id(req.params.id ?? input.product_id),
                ids = Input.ids(input.finishing_ids ?? []);
            if (!(await schema.has('products', 'finishing_ids')))
                throw new BusinessError('Pengaturan finishing produk belum tersedia.');
            await model.find('products', store, product, true);
            if ((await Finishings.finishingsByIds(store, ids)).length !== ids.length)
                throw new BusinessError('Pilih finishing dari toko yang sama.');
            await model.productFinishings(product, ids);
        })(req, res, next);
    },
    async refresh(req, res) {
        const all = req.body.scope === 'all';
        if (all && req.administrator.access !== 'ALL') {
            const error = new BusinessError('Update cache semua cabang hanya untuk akses ALL.');
            error.status = 403;
            throw error;
        }
        const stores = await Stores.visible(req.administrator.access);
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
    },
    modules,
};

module.exports = ProductController;
