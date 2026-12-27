const CatalogContext = require('./CatalogContext');
const Input = require('../../requests/center/PricingRequest');
const Model = require('../../models/center/Pricing');
const Promotion = require('../../models/ProductPromotion');
const Tiers = require('../ProductPriceTierController');
const BusinessError = require('../../utils/BusinessError');

const PromotionController = {
    async index(req, res, next) {
        return CatalogContext.read(async ({ req, db, schema, stores, store }) => {
            const model = Model,
                ready =
                    (await schema.has('product_promotions')) &&
                    (await Tiers.create(db, schema).isAvailable()),
                categories = store ? await model.catalogByCategory('categories', store, 0) : [],
                products = store
                    ? (await model.products(store))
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
            const rules = store && ready ? await model.promotions(store, schema) : [],
                found = rules.find((r) => Number(r.product_id) === selected);
            const rule = found
                ? {
                      product_id: found.product_id,
                      buy_quantity: found.buy_quantity,
                      free_quantity: found.free_quantity,
                  }
                : null;
            return {
                stores,
                store,
                category,
                selected,
                categories,
                products,
                product,
                rule,
                rules,
                ready,
            };
        })(req, res, next);
    },
    async save(req, res, next) {
        return CatalogContext.write(['product_promotions'], async ({ db, schema, store, input }) => {
            const model = Model,
                command = Input.command(input),
                id = Input.id(input.product_id);
            if (
                !(await schema.has('product_promotions')) ||
                !(await Tiers.create(db, schema).isAvailable())
            )
                throw new BusinessError('Pengaturan promo dan harga bertingkat belum tersedia.');
            if (command === 'delete') await model.deletePromotion(store, id);
            else {
                await model.find('products', store, id, true);
                const product = (await model.products(store)).find(
                    (p) => Number(p.product_id) === id && p.category != null
                );
                if (!product || !Promotion.eligible(product))
                    throw new BusinessError('Pilih produk PCS dengan perhitungan per pcs.');
                await model.savePromotion(
                    store,
                    id,
                    Input.quantity(input.buy_quantity),
                    Input.quantity(input.free_quantity)
                );
            }
            return { product_id: id };
        })(req, res, next);
    },
};

module.exports = PromotionController;
