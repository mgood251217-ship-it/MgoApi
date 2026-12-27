const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
const Prices = require('../ProductFinishingPriceController');
const Finishings = require('../../models/ProductFinishing');
const BusinessError = require('../../utils/BusinessError');
const eligible = (p) =>
    Prices.requiresDimensions(p) ||
    (['LASER', 'LASER A3'].includes(String(p.category).trim().toUpperCase()) &&
        ['PCS', '~'].includes(p.unit_type));

async function assign(model, store, product, id, db, schema) {
    await model.find('finishings', store, id, true);
    await model.find('products', store, product, true);
    const allowed =
        (await Finishings.allowedIdsByProducts(store, [product], schema))[product] || [];
    if (!allowed.includes(id)) {
        if (!(await schema.has('products', 'finishing_ids')))
            throw new BusinessError('Pengaturan finishing produk belum tersedia.');
        await model.productFinishings(product, [...allowed, id]);
    }
}

const PackagePriceController = {
    async index(req, res, next) {
        return CatalogContext.read(async ({ model, schema, db, stores, store }) => {
            const prices = Prices.create(db, schema);
            const ready = (await prices.model.table()) === 'product_package';
            const products = store
                ? (await model.products(store)).filter(eligible).map((product) => ({
                      ...product,
                      supports_size: Prices.supportsDimensions(product),
                      requires_size: Prices.requiresDimensions(product),
                  }))
                : [];
            const rules = store ? await prices.getByStore(store, 0, false) : [];
            const counts = store
                ? await model.usage(store, 'product_finishing_price_id', schema)
                : [];
            for (const rule of rules)
                rule.order_item_count = Number(
                    counts.find(
                        (c) =>
                            Number(c.product_id) === Number(rule.product_id) &&
                            Number(c.id) === Number(rule.id)
                    )?.item_count || 0
                );
            return {
                stores,
                store_id: store,
                products,
                finishings: store ? await model.finishings(store) : [],
                rules,
                ready,
            };
        })(req, res, next);
    },
    async rules(req, res, next) {
        return CatalogContext.lookup(async ({ req, db, schema, model, store }) => {
            const category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
            if (category) await model.lookupCategory(store, category);
            return (await Prices.create(db, schema).getByStore(store, category, false)).map(
                (row) => ({
                    ...row,
                    active: 1,
                })
            );
        })(req, res, next);
    },
    async save(req, res, next) {
        return CatalogContext.write(
            ['product_finishing_prices', 'finishings', 'products', 'product_finishings'],
            async ({ db, model, schema, store, input }) => {
                if ((await Prices.create(db, schema).model.table()) !== 'product_package')
                    throw new BusinessError('Tabel product_package belum tersedia.');
                const command = Input.text(input.command);
                if (!['add', 'update', 'update_price', 'delete'].includes(command))
                    throw new BusinessError('Aksi tidak valid.');
                const old =
                    command === 'add'
                        ? null
                        : await model.find('product_package', store, Input.id(input.id), true);
                if (command === 'delete') {
                    await model.remove('product_package', store, old.id);
                    return { id: old.id };
                }
                const price = Input.decimal(input.price, 2, 9999999999999.99, true);
                if (old) {
                    const finishing =
                        command === 'update'
                            ? Input.id(input.finishing_id)
                            : Number(old.finishing_id);
                    if (command === 'update') {
                        await assign(model, store, Number(old.product_id), finishing, db, schema);
                        await model.duplicate(
                            'product_package',
                            store,
                            {
                                product_id: old.product_id,
                                finishing_id: finishing,
                                panjang: old.panjang,
                                lebar: old.lebar,
                            },
                            old.id,
                            schema
                        );
                    }
                    await model.update(
                        'product_package',
                        old.id,
                        { finishing_id: finishing, price },
                        schema
                    );
                    return { id: old.id };
                }
                const product = (await model.products(store)).find(
                    (p) => Number(p.product_id) === Input.id(input.product_id)
                );
                if (!product || !eligible(product))
                    throw new BusinessError(
                        'Pilih bahan INDOOR, OUTDOOR, atau LASER dari toko yang sama.'
                    );
                const sized =
                    Prices.requiresDimensions(product) ||
                    (Prices.supportsDimensions(product) &&
                        ((input.panjang ?? '') !== '' || (input.lebar ?? '') !== ''));
                let finishing = input.finishing_id ? Input.id(input.finishing_id) : 0;
                if (!finishing) {
                    const name = Input.name(input.finishing_name, 150, true),
                        matches = (await model.finishings(store)).filter(
                            (f) => Input.name(f.name, 150, true) === name
                        );
                    if (matches.length === 1) finishing = Number(matches[0].finishing_id);
                }
                if (!finishing)
                    throw new BusinessError('Pilih finishing yang tersedia pada toko ini.');
                await assign(model, store, Number(product.product_id), finishing, db, schema);
                const data = {
                    product_id: product.product_id,
                    finishing_id: finishing,
                    panjang: sized ? Input.decimal(input.panjang, 4, 999999.9999, true) : 0,
                    lebar: sized ? Input.decimal(input.lebar, 4, 999999.9999, true) : 0,
                };
                await model.duplicate('product_package', store, data, 0, schema);
                return {
                    id: await model.insert(
                        'product_package',
                        { ...data, store_id: store, price },
                        schema
                    ),
                };
            }
        )(req, res, next);
    },
};

module.exports = PackagePriceController;
