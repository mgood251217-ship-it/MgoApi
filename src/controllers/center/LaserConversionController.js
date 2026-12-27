const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
const Laser = require('../ProductLaserConversionController');
const Finishing = require('../ProductFinishingController');
const FinishingModel = require('../../models/ProductFinishing');
const BusinessError = require('../../utils/BusinessError');
const category = (p) => String(p.category).trim().toUpperCase();

const LaserConversionController = {
    async index(req, res, next) {
        return CatalogContext.read(async ({ db, model, schema, stores, store }) => {
            const laser = Laser.create(db, schema),
                all = store
                    ? (await model.products(store)).filter((p) =>
                          ['PCS', '~'].includes(p.unit_type)
                      )
                    : [];
            const products = all.filter((p) => category(p) === 'ANEKA CETAK');
            return {
                stores,
                store_id: store,
                products,
                laserProducts: all.filter((p) => category(p) === 'LASER A3'),
                finishings: store ? await model.finishings(store) : [],
                rules: store ? await laser.getByStore(store) : [],
                productFinishings: store
                    ? await FinishingModel.allowedIdsByProducts(
                          store,
                          products.map((p) => p.product_id),
                          schema
                      )
                    : [],
                ready: await laser.model.hasVariants(schema),
                materialsReady: await laser.model.hasOrderMaterials(schema),
            };
        })(req, res, next);
    },
    async rules(req, res, next) {
        return CatalogContext.lookup(async ({ req, db, schema, model, store }) => {
            const category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
            if (category) await model.lookupCategory(store, category);
            return (await Laser.create(db, schema).getByStore(store)).filter(
                (row) => !category || Number(row.category_id) === category
            );
        })(req, res, next);
    },
    async save(req, res, next) {
        return CatalogContext.write(['product_laser_conversion'], async ({ db, model, schema, store, input }) => {
            const laser = Laser.create(db, schema);
            if (!(await laser.model.hasVariants(schema)))
                throw new BusinessError('Pengaturan konversi print laser belum tersedia.');
            const command = Input.text(input.command || 'save');
            if (!['save', 'delete'].includes(command)) throw new BusinessError('Aksi tidak valid.');
            const old =
                input.id && Number(input.id)
                    ? await model.find('product_laser_conversion', store, Input.id(input.id), true)
                    : null;
            if (command === 'delete') {
                if (!old) throw new BusinessError('Aturan tidak ditemukan.');
                await model.remove('product_laser_conversion', store, old.id);
                return { id: old.id };
            }
            const products = await model.products(store),
                productId = Input.id(input.product_id ?? old?.product_id),
                materialId = Input.id(input.laser_product_id);
            const product = products.find((p) => Number(p.product_id) === productId),
                material = products.find((p) => Number(p.product_id) === materialId);
            if (
                !product ||
                category(product) !== 'ANEKA CETAK' ||
                !['PCS', '~'].includes(product.unit_type) ||
                !material ||
                category(material) !== 'LASER A3' ||
                !['PCS', '~'].includes(material.unit_type)
            )
                throw new BusinessError(
                    'Pilih produk Aneka Cetak dan bahan LASER A3 pada toko yang sama.'
                );
            let size = Input.text(input.size || '').replace(/\s+/gu, ' ');
            if (size === '-') size = '';
            if ([...size].length > 64) throw new BusinessError('Ukuran maksimal 64 karakter.');
            const finishingIds = Input.ids(input.finishing_ids ?? [], 100).sort((a, b) => a - b),
                finishing = finishingIds.join(',');
            if (finishing.length > 255)
                throw new BusinessError('Daftar finishing terlalu panjang.');
            await Finishing.create(db, schema).validate(store, productId, finishing);
            const unique = {
                product_id: productId,
                size,
                finishing_ids: finishing,
            };
            if (await laser.model.hasOrderMaterials(schema)) unique.laser_product_id = materialId;
            await model.duplicate('product_laser_conversion', store, unique, old?.id || 0, schema);
            const data = {
                ...unique,
                laser_product_id: materialId,
                product_quantity: Input.quantity(input.product_quantity),
                print_quantity: Input.quantity(input.print_quantity),
                price: Input.decimal(input.price, 2, 9999999999999.99, true),
            };
            if (old) await model.update('product_laser_conversion', old.id, data, schema);
            return {
                id:
                    old?.id ||
                    (await model.insert(
                        'product_laser_conversion',
                        { ...data, store_id: store },
                        schema
                    )),
            };
        })(req, res, next);
    },
};

module.exports = LaserConversionController;
