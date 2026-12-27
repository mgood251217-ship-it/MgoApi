const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
const Bundles = require('../ProductBundleController');
const Variants = require('../ProductVariantController');
const Laser = require('../ProductLaserConversionController');
const { tracksStock } = require('../../utils/productStock');
const BusinessError = require('../../utils/BusinessError');
const eligible = (p) =>
    ['PCS', '~'].includes(p.unit_type) &&
    ['TEKSTIL', 'PAKAIAN', 'JERSEY', 'PELENGKAP', 'ANEKA CETAK'].includes(
        String(p.category).trim().toUpperCase()
    );
async function context(db, schema, store, products, bundles) {
    return {
        products: new Map(products.map((p) => [Number(p.product_id), p])),
        parents: new Set(bundles.map((b) => Number(b.product_id))),
        variants: await Variants.create(db, schema).getByProducts(
            store,
            products.map((p) => p.product_id)
        ),
        laser: await Laser.create(db, schema).getByStore(store, true),
    };
}

const BundleController = {
    async index(req, res, next) {
        return CatalogContext.read(async ({ db, model, schema, stores, store }) => {
            const core = Bundles.create(db, schema),
                ready = await core.isAvailable(),
                products = store && ready ? (await model.products(store)).filter(eligible) : [];
            const variants =
                store && ready
                    ? Object.values(
                          await Variants.create(db, schema).getByProducts(
                              store,
                              products.map((p) => p.product_id)
                          )
                      ).flat()
                    : [];
            const bundles = store && ready ? await core.getCatalog(store) : [];
            return {
                stores,
                store,
                ready,
                products,
                variants,
                rules: store && ready ? await Laser.create(db, schema).getByStore(store, true) : [],
                bundles: bundles.map((b) => ({ ...b, display_items: b.contents })),
                warnings: [],
            };
        })(req, res, next);
    },
    async save(req, res, next) {
        return CatalogContext.write(
            ['product_bundles', 'products'],
            async ({ db, model, schema, store, input }) => {
                const core = Bundles.create(db, schema);
                if (!(await core.isAvailable()))
                    throw new BusinessError('Pengaturan paket gabungan belum tersedia.');
                const id = Input.id(input.product_id),
                    price = Input.decimal(input.price, 2, 9999999999999.99, true),
                    products = await model.products(store),
                    product = products.find((p) => Number(p.product_id) === id);
                if (
                    !product ||
                    !eligible(product) ||
                    tracksStock(product) ||
                    String(product.category).trim().toUpperCase() !== 'PELENGKAP'
                )
                    throw new BusinessError(
                        'Pilih produk induk PELENGKAP PCS dengan Kelola stok dimatikan.'
                    );
                if ((await Variants.create(db, schema).getByProduct(store, id)).length)
                    throw new BusinessError('Produk induk paket tidak memakai varian sendiri.');
                const bundles = await core.model.getByStore(store, schema),
                    bundle = { product_id: id, items: input.items };
                core.compile(bundle, await context(db, schema, store, products, bundles));
                const old = bundles.find((b) => Number(b.product_id) === id);
                const bundleId =
                    old?.id ||
                    (await model.insert(
                        'product_bundles',
                        { store_id: store, product_id: id, price },
                        schema
                    ));
                if (old) await model.update('product_bundles', bundleId, { price }, schema);
                await model.bundleItemsDelete(bundleId);
                for (const item of input.items)
                    await model.insert(
                        'product_bundle_items',
                        {
                            bundle_id: bundleId,
                            product_id: Input.id(item.product_id),
                            product_variant_id: Number(item.product_variant_id) || null,
                            laser_conversion_id: Number(item.laser_conversion_id) || null,
                            quantity: Number(item.quantity),
                            size: Input.text(item.size || ''),
                        },
                        schema
                    );
                await model.update('products', id, { price }, schema);
                return { id: bundleId };
            }
        )(req, res, next);
    },
    async delete(req, res, next) {
        return CatalogContext.write(['product_bundles', 'products'], async ({ db, model, store, req }) => {
            const id = Input.id(req.params.id);
            await model.find('product_bundles', store, id, true);
            await model.bundleItemsDelete(id);
            await model.remove('product_bundles', store, id);
            return { id };
        })(req, res, next);
    },
};

module.exports = BundleController;
