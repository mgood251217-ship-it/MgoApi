const ProductBundle = require('../models/ProductBundle');
const ProductVariantController = require('./ProductVariantController');
const ProductLaserConversionController = require('./ProductLaserConversionController');
const BusinessError = require('../utils/BusinessError');

class ProductBundleController {
    constructor(db, schema) {
        this.model = new ProductBundle(db, schema);
        this.variants = new ProductVariantController(db, schema);
        this.laser = new ProductLaserConversionController(db, schema);
    }

    countsForProducts(store, ids) {
        return this.model.countsForProducts(store, ids);
    }

    compile(bundle, context) {
        if (!Array.isArray(bundle.items) || bundle.items.length < 2 || bundle.items.length > 30)
            throw new BusinessError('Isi paket harus 2 sampai 30 baris produk.');
        const result = [],
            seen = new Set();
        for (const item of bundle.items) {
            const id = Number(item.product_id),
                quantity = Number(item.quantity),
                laserId = Number(item.laser_conversion_id || 0);
            if (
                !Number.isInteger(laserId) ||
                laserId < 0 ||
                (item.size != null && !['number', 'string'].includes(typeof item.size))
            )
                throw new BusinessError('Pilihan isi paket tidak valid.');
            if (
                !Number.isInteger(id) ||
                id < 1 ||
                !Number.isInteger(quantity) ||
                quantity < 1 ||
                quantity > 10000 ||
                id === Number(bundle.product_id)
            )
                throw new BusinessError('Produk isi dan jumlah paket tidak valid.');
            const product = context.products.get(id);
            if (
                !product ||
                !['PCS', '~'].includes(product.unit_type) ||
                !['TEKSTIL', 'PAKAIAN', 'JERSEY', 'PELENGKAP', 'ANEKA CETAK'].includes(
                    String(product.category).trim().toUpperCase()
                )
            )
                throw new BusinessError(
                    'Isi paket harus barang PCS/~ dari Tekstil, Pelengkap, atau Aneka Cetak pada toko yang sama.'
                );
            if (context.parents.has(id))
                throw new BusinessError('Paket tidak boleh berisi paket lain.');
            const options = context.variants[id] || [],
                variant = options.find(
                    (row) => Number(row.id) === Number(item.product_variant_id || 0)
                );
            if (!variant && (Number(item.product_variant_id) || options.length))
                throw new BusinessError(
                    'Pilih kombinasi varian yang tersedia. Jika pilihan varian belum muncul, perbarui aplikasi atau muat ulang data.'
                );
            const rule = context.laser.find(
                (row) => Number(row.id) === laserId && Number(row.product_id) === id
            );
            if (String(product.category).trim().toUpperCase() === 'ANEKA CETAK' && !rule)
                throw new BusinessError(
                    'Pilih aturan konversi print laser untuk produk Aneka Cetak.'
                );
            if (laserId && !rule)
                throw new BusinessError('Aturan print laser tidak tersedia untuk produk ini.');
            if (variant && rule)
                throw new BusinessError(
                    'Varian produk dan konversi laser tidak dapat digabung pada satu isi paket.'
                );
            const size = String(item.size || '').trim();
            if (Buffer.byteLength(size) > 80) throw new BusinessError('Ukuran terlalu panjang.');
            const key = JSON.stringify([
                id,
                variant?.id || 0,
                rule?.id || 0,
                String(rule ? rule.size : size).toUpperCase(),
            ]);
            if (seen.has(key))
                throw new BusinessError(
                    'Isi produk/varian yang sama cukup satu baris; ubah jumlahnya.'
                );
            seen.add(key);
            result.push({
                product,
                variant: variant || null,
                laser: rule || null,
                quantity,
                size: rule ? rule.size : size,
                finishing: rule ? rule.finishing_ids : '',
            });
        }
        return result;
    }

    async getCatalog(store) {
        const bundles = await this.model.getByStore(store);
        if (!bundles.length) return [];
        const ids = [
            ...new Set(
                bundles.flatMap((bundle) => bundle.items.map((item) => Number(item.product_id)))
            ),
        ];
        const context = {
            products: new Map(
                (await this.model.productsByIds(store, ids)).map((row) => [
                    Number(row.product_id),
                    row,
                ])
            ),
            parents: new Set(bundles.map((row) => Number(row.product_id))),
            variants: await this.variants.getByProducts(store, ids),
            laser: await this.laser.getByStore(store, true),
        };
        for (const bundle of bundles) {
            bundle.contents = [];
            bundle.valid = true;
            try {
                for (const item of this.compile(bundle, context)) {
                    let label = item.product.name;
                    if (item.variant) label += ' - ' + item.variant.label;
                    if (item.laser)
                        label +=
                            ' - ' +
                            [item.laser.laser_name, item.laser.size, item.laser.finishing_names]
                                .filter(Boolean)
                                .join(' / ');
                    bundle.contents.push({ quantity: item.quantity, label });
                }
            } catch (e) {
                if (!e.business) throw e;
                bundle.valid = false;
                bundle.error = e.message;
            }
        }
        return bundles;
    }

    isAvailable() {
        return this.model.isAvailable();
    }

    async orderItems(store, start, end) {
        if (!(await this.isAvailable())) return [];
        const items = [];
        for (const row of await this.model.orderItems(store, start, end)) {
            const bundle = JSON.parse(row.tier_price_data).bundle;
            for (const item of bundle?.items || [])
                items.push({
                    ...item,
                    quantity: Number(item.quantity) * Math.trunc(Number(row.quantity)),
                });
        }
        return items;
    }

    async quantityRows(store, start, end, categories = null) {
        const ProductionComponent = require('../models/ProductionComponent'),
            masters = new ProductionComponent(this.model.db, this.model.schema);
        const names = new Map(
                (await masters.getByStore(store)).map((row) => [Number(row.id), row.name])
            ),
            totals = new Map();
        for (const item of await this.orderItems(store, start, end)) {
            if (
                categories !== null &&
                ![categories].flat().includes(String(item.product.category).trim().toUpperCase())
            )
                continue;
            const recipe = item.variant?.components?.length
                ? item.variant.components
                : [
                      {
                          name:
                              item.product.name + (item.variant ? ' - ' + item.variant.label : ''),
                          quantity: 1,
                      },
                  ];
            for (const component of recipe) {
                const name = names.get(Number(component.component_id || 0)) ?? component.name;
                totals.set(
                    name,
                    (totals.get(name) || 0) + Number(component.quantity) * item.quantity
                );
            }
        }
        const { round } = require('../utils/orderValues');
        return [...totals]
            .filter(([, qty]) => qty !== 0)
            .map(([name, qty]) => ({
                name,
                total_qty: round(qty, 4),
            }));
    }

    async laserRows(store, start, end) {
        const totals = Object.create(null);
        for (const item of await this.orderItems(store, start, end)) {
            if (item.laser)
                totals[item.laser.laser_name] =
                    (totals[item.laser.laser_name] || 0) +
                    ProductLaserConversionController.printQuantity(item.quantity, item.laser);
        }
        return Object.keys(totals).length ? totals : [];
    }
}

module.exports = ProductBundleController;
