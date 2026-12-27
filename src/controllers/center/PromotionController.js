const { read, write } = require('./CatalogContext');
const Input = require('../../requests/center/PricingRequest');
const Model = require('../../models/center/Pricing');
const Promotion = require('../../models/ProductPromotion');
const Tiers = require('../ProductPriceTierController');
const BusinessError = require('../../utils/BusinessError');
const index = read(async ({ req, db, schema, stores, store }) => {
    const model = Model,
        ready =
            (await schema.has('product_promotions')) && (await new Tiers(db, schema).isAvailable()),
        categories = store ? await model.catalogByCategory('categories', store, 0, db) : [],
        products = store
            ? (await model.products(store, db))
                  .filter((p) => p.category != null)
                  .sort(
                      (a, b) =>
                          a.name.localeCompare(b.name) ||
                          Number(a.product_id) - Number(b.product_id)
                  )
            : [];
    let selected = Input.id(req.query.product_id || 0, 'Produk tidak valid.', 0),
        product = products.find((p) => Number(p.product_id) === selected) || null,
        category = Input.id(
            req.query.category_id ?? product?.category_id ?? 0,
            'Kategori tidak valid.',
            0
        );
    if (!categories.some((c) => Number(c.category_id) === category)) category = 0;
    if (!product || (category && Number(product.category_id) !== category)) {
        selected = 0;
        product = null;
    }
    const rules = store && ready ? await model.promotions(store, db, schema) : [],
        found = rules.find((r) => Number(r.product_id) === selected);
    const rule = found
        ? {
              product_id: found.product_id,
              buy_quantity: found.buy_quantity,
              free_quantity: found.free_quantity,
          }
        : null;
    return { stores, store, category, selected, categories, products, product, rule, rules, ready };
});
const save = write(['product_promotions'], async ({ db, schema, store, input }) => {
    const model = Model,
        command = Input.command(input),
        id = Input.id(input.product_id);
    if (!(await schema.has('product_promotions')) || !(await new Tiers(db, schema).isAvailable()))
        throw new BusinessError('Pengaturan promo dan harga bertingkat belum tersedia.');
    if (command === 'delete') await model.deletePromotion(store, id, db);
    else {
        await model.find('products', store, id, true, db);
        const product = (await model.products(store, db)).find(
            (p) => Number(p.product_id) === id && p.category != null
        );
        if (!product || !Promotion.eligible(product))
            throw new BusinessError('Pilih produk PCS dengan perhitungan per pcs.');
        await model.savePromotion(
            store,
            id,
            Input.quantity(input.buy_quantity),
            Input.quantity(input.free_quantity),
            db
        );
    }
    return { product_id: id };
});
module.exports = { index, save };
