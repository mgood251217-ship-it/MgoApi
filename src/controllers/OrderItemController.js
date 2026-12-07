const Schema = require('../models/Schema');
const Order = require('../models/Order');
const Tier = require('./ProductPriceTierController');
const Variant = require('./ProductVariantController');
const Package = require('./ProductFinishingPriceController');
const Laser = require('./ProductLaserConversionController');
const Finishing = require('./ProductFinishingController');
const Bundle = require('./ProductBundleController');
const Promotion = require('../models/ProductPromotion');
const {
    tracksStock,
    productUnitType,
    finishingUsesLegacyLength,
} = require('../utils/productStock');
const { moneyInputDecimal, moneyCents } = require('../utils/money');
const { number, integer, round, json, phpJson, key } = require('../utils/orderValues');
const BusinessError = require('../utils/BusinessError');
const { isDeepStrictEqual } = require('util');

class OrderItemController {
    constructor(db, store) {
        this.db = db;
        this.store = Number(store);
        this.schema = new Schema(db);
        this.orders = Order.forConnection(db);
        this.tiers = new Tier(db, this.schema);
        this.variants = new Variant(db, this.schema);
        this.packages = new Package(db, this.schema);
        this.laser = new Laser(db, this.schema);
        this.finishings = new Finishing(db, this.schema);
        this.bundles = new Bundle(db, this.schema);
    }

    async ownedOrder(order, lock = false) {
        const [[row]] = await this.db.query(
            'SELECT * FROM orders WHERE order_id=? AND store_id=?' + (lock ? ' FOR UPDATE' : ''),
            [order, this.store]
        );
        if (!row) throw new BusinessError('Nota tidak ditemukan pada toko ini.');
        return row;
    }

    async finishingData(value, length, width) {
        const ids = [
            ...new Set(
                String(value || '')
                    .split(',')
                    .filter((v) => v.trim() !== '' && Number.isFinite(Number(v)))
                    .map(integer)
            ),
        ];
        const rows = ids.length ? await this.finishings.model.finishingsByIds(this.store, ids) : [];
        return {
            ids,
            price: rows.reduce((sum, row) => sum + Number(row.price), 0),
            stocks: rows.filter(tracksStock).map((row) => ({
                finishing_id: Number(row.finishing_id),
                qty: length > 0 && width > 0 ? length * width : 1,
            })),
        };
    }

    requiredStock(product, qty, length, width, weight, pack) {
        if (pack && !Package.requiresDimensions(product)) return qty;
        if (['DTF', 'DTF UV'].includes(product.category) && length > 0) return length * qty;
        if (length > 0 && width > 0) return length * width * qty;
        if (weight > 0) return weight * qty;
        return qty;
    }

    calculate(product, base, finishing, qty, length, width, time, weight, size) {
        let unit = base + finishing;
        const type = productUnitType(product),
            category = product.category,
            name = product.name;
        if (type === 'M2') unit *= ['DTF', 'DTF UV'].includes(category) ? length : length * width;
        if (type === 'CM2') unit *= length * width;
        if (Tier.isWeightMaterial(product)) {
            weight = Tier.weightInput(product, weight, size);
            if (weight > 0) {
                unit *= weight;
                size = weight + ' KG';
            }
        }
        if (Tier.usesTime(product)) {
            const minute = String(type).trim().toUpperCase() === 'MENIT';
            time = time > 0 ? time : Tier.timeFromSize(size);
            if (minute && (!Number.isFinite(time) || time <= 0))
                throw new BusinessError('Waktu pengerjaan harus lebih dari 0 menit.');
            const setting =
                String(category).toUpperCase() === 'JASA' &&
                String(name).toUpperCase() === 'SETTING';
            if (setting) time = Math.max(15, time);
            unit *= setting && !minute ? time / 60 : time;
            size = time + ' MENIT';
        }
        if (
            category === 'TEKSTIL' ||
            (category === 'DTF' && name.includes('KAOS') && type === 'PCS')
        )
            unit +=
                {
                    '5XL': 50000,
                    '4XL': 40000,
                    '3XL': 30000,
                    '2XL': 20000,
                    XL: 10000,
                }[size] || 0;
        let amount = unit * qty;
        if (category === 'AKRILIK' && name === 'PRINT UV' && amount < 7500) amount = 7500;
        return {
            unit,
            size,
            amount,
        };
    }

    async prepare(data, preview = false) {
        if (data.item_type === 'finishing') {
            try {
                return await this.prepareFinishing(data);
            } catch (e) {
                e.previewDebug = true;
                throw e;
            }
        }
        const productId = integer(data.product_id),
            order = integer(data.order_id),
            quantity = Math.max(1, integer(data.quantity ?? 1));
        let size = String(data.size ?? '-').trim(),
            length = number(data.panjang),
            width = number(data.lebar),
            time = number(data.waktu),
            weight = number(data.kiloan);
        if (length > 0 && width > 0) size = length + 'x' + width;
        const [[product]] = await this.db.query(
            'SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON c.category_id=p.category_id WHERE p.product_id=?',
            [productId]
        );
        if (!product) {
            const e = new BusinessError('Produk tidak ditemukan');
            e.status = 404;
            throw e;
        }
        if (Number(product.store_id) !== this.store)
            throw new BusinessError('Produk bukan milik toko ini');
        const bundle = await this.prepareBundle(product, data);
        if (bundle) return bundle;
        const variant = await this.variants.resolve(this.store, product, data);
        if (variant) product.price = variant.price;
        const finishing = String(data.finishing ?? '-').trim();
        await this.finishings.validate(
            this.store,
            productId,
            finishing,
            integer(data.order_item_id)
        );
        const aneka =
            String(product.category).trim().toUpperCase() === 'ANEKA CETAK' &&
            !Tier.usesTime(product) &&
            !Tier.isWeightMaterial(product);
        let laser = null,
            pack = null;
        if (aneka) {
            length = width = 0;
            size = Laser.normalizeSize(data.size ?? '') || '-';
            laser = await this.laser.resolve(
                this.store,
                productId,
                size,
                finishing,
                data.laser_product_id ?? 0
            );
        } else pack = await this.packages.resolve(this.store, productId, finishing, length, width);
        if (variant && (pack || laser))
            throw new BusinessError(
                'Harga varian tidak digabung dengan harga paket atau konversi print laser.'
            );
        const discountInput = moneyInputDecimal(data.diskon === '' ? 0 : (data.diskon ?? 0));
        if (discountInput === null)
            throw new BusinessError('Diskon harus berupa angka dengan maksimal 2 angka desimal.');
        let discount = Number(discountInput);
        if (pack || (laser && laser.price !== null)) discount = Math.max(0, discount);
        else if (preview)
            discount =
                discount > 0 ? discount : Number(await this.orders.getDiscount(order, productId));
        else {
            if (discount > 0) {
                if (await this.orders.checkDiscount(order, productId))
                    await this.orders.updateDiscount(order, productId, discount);
                else await this.orders.createDiscount(order, productId, discount);
            }
            discount = Number(await this.orders.getDiscount(order, productId));
        }
        if (Tier.isWeightMaterial(product)) {
            try {
                weight = Tier.weightInput(product, weight, size);
            } catch (e) {
                e.previewDebug = true;
                throw e;
            }
            if (weight > 0) {
                length = width = time = 0;
                size = weight + ' KG';
            }
        }
        if (aneka) weight = time = 0;
        if (pack) {
            weight = time = 0;
            if (!Number(pack.requires_size)) {
                length = width = 0;
                size = '-';
            }
        }
        const stock = this.requiredStock(product, quantity, length, width, weight, !!pack);
        const f = pack
            ? {
                  ids: [Number(pack.finishing_id)],
                  price: 0,
                  stocks: tracksStock({
                      track_stock: pack.finishing_track_stock,
                  })
                      ? [
                            {
                                finishing_id: Number(pack.finishing_id),
                                qty: 1,
                            },
                        ]
                      : [],
              }
            : await this.finishingData(finishing, length, width);
        let pricing;
        try {
            pricing = pack
                ? Package.calculate(pack, quantity, discount)
                : this.calculate(
                      product,
                      Number(product.price) - discount,
                      f.price,
                      quantity,
                      length,
                      width,
                      time,
                      weight,
                      size
                  );
        } catch (e) {
            e.previewDebug = true;
            throw e;
        }
        if (laser && laser.price !== null) {
            const unit = Math.max(0, Number(laser.price) - discount);
            pricing = {
                unit,
                amount: unit * quantity,
                size: laser.size || '-',
            };
        }
        const item = {
            success: true,
            order_id: order,
            product_id: productId,
            product,
            judul: String(data.judul ?? '').trim(),
            size: pricing.size,
            quantity,
            product_variant_id: variant?.id ?? null,
            product_variant_data: variant ? phpJson(Variant.productionData(variant)) : null,
            variant,
            stok_butuh: stock,
            finishing_str: f.ids.length ? f.ids.join(',') : '-',
            finishing_to_reduce: f.stocks.map((row) => ({
                ...row,
                qty: row.qty * quantity,
            })),
            product_finishing_price_id: pack ? Number(pack.id) : null,
            is_laser_variant: aneka,
            laser_product_id: laser ? Number(laser.laser_product_id) : null,
            unit: pricing.unit,
            amount: pricing.amount,
        };
        await this.tiers.preview(
            item,
            product,
            this.store,
            data,
            discount,
            !!pack || !!(laser && laser.price !== null)
        );
        return item;
    }

    async prepareFinishing(input) {
        const [[column]] = await this.db.query(
            "SELECT IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='order_items' AND COLUMN_NAME='product_id'"
        );
        if (column?.IS_NULLABLE !== 'YES')
            throw new BusinessError('Jalankan SQL standalone_finishing_sales.sql terlebih dahulu.');
        const id = Number(input.finishing_id),
            qty = Number(input.quantity);
        if (
            !Number.isSafeInteger(id) ||
            id < 1 ||
            !Number.isSafeInteger(qty) ||
            qty < 1 ||
            qty > 1000000
        )
            throw new BusinessError('Pilih finishing dan isi jumlah dengan benar.');
        const finishing = (await this.finishings.model.finishingsByIds(this.store, [id]))[0];
        if (!finishing) throw new BusinessError('Finishing tidak tersedia pada toko ini.');
        const old = integer(input.order_item_id)
            ? await this.orders.getOrderItem(integer(input.order_item_id), this.store)
            : null;
        let previous =
            old && Number(old.order_id) === integer(input.order_id)
                ? json(old.tier_price_data || '{}').standalone_finishing
                : null;
        if (Number(previous?.id) !== id) previous = null;
        const legacy = previous && finishingUsesLegacyLength(previous, old.size),
            calculation = productUnitType(finishing),
            length = number(input.panjang),
            width = number(input.lebar);
        let factor = 1,
            size = '-',
            unitType = String(finishing.unit_type).trim().toUpperCase();
        if (legacy) {
            if (length <= 0) throw new BusinessError('Isi panjang lebih dari 0.');
            factor = length;
            unitType = previous.unit_type;
            size = length + ' ' + unitType;
        } else if (['M2', 'CM2'].includes(calculation)) {
            if (length <= 0 || width <= 0)
                throw new BusinessError('Isi panjang dan lebar lebih dari 0.');
            factor = length * width;
            size = length + 'x' + width;
        } else if (!['PCS', '~'].includes(unitType))
            throw new BusinessError('Satuan finishing ini belum mendukung penjualan terpisah.');
        let price = Number(finishing.price);
        if (previous && old.size === size && productUnitType(previous) === calculation)
            price = Number(previous.price);
        const discount = moneyInputDecimal(input.diskon === '' ? 0 : (input.diskon ?? 0));
        if (discount === null || Number(discount) < 0)
            throw new BusinessError('Diskon tidak valid.');
        const unit = round(Math.max(0, price * factor - Number(discount))),
            amount = round(unit * qty);
        if (!Number.isFinite(amount) || amount > 9999999999999.99)
            throw new BusinessError('Jumlah atau ukuran terlalu besar.');
        const snapshot = {
            rules: [],
            factor,
            normal: unit,
            base: price,
            discount: Number(discount),
            stock: {
                products: [],
                finishings: tracksStock(finishing)
                    ? {
                          [id]: factor,
                      }
                    : [],
            },
            standalone_finishing: {
                id,
                name: finishing.name,
                unit_type: unitType,
                price,
            },
        };
        return {
            item_type: 'finishing',
            order_id: integer(input.order_id),
            product_id: null,
            product: {
                unit_type: 'PCS',
                track_stock: 0,
            },
            judul: finishing.name,
            size,
            quantity: qty,
            stok_butuh: 0,
            finishing_str: String(id),
            finishing_to_reduce: tracksStock(finishing)
                ? [
                      {
                          finishing_id: id,
                          qty: factor * qty,
                      },
                  ]
                : [],
            unit,
            amount,
            product_finishing_price_id: null,
            laser_product_id: null,
            tier_price_data: JSON.stringify(snapshot),
        };
    }

    async prepareBundle(product, input) {
        if (!(await this.bundles.model.isAvailable())) return null;
        const old = integer(input.order_item_id)
            ? await this.orders.getOrderItem(integer(input.order_item_id), this.store)
            : null;
        const saved =
            old &&
            Number(old.order_id) === integer(input.order_id) &&
            Number(old.product_id) === Number(product.product_id)
                ? json(old.tier_price_data || '{}').bundle
                : null;
        const definition = await this.bundles.model.find(this.store, product.product_id);
        if (!saved && !definition) return null;
        if (input.bundle_child) throw new BusinessError('Paket tidak boleh berisi paket lain.');
        if (
            (input.product_variant_id && input.product_variant_id !== '0') ||
            Laser.finishingIds(input.finishing || '').length
        )
            throw new BusinessError(
                'Paket gabungan memakai pilihan isi yang diatur di Center, tanpa finishing tambahan pada produk paket.'
            );
        const quantity = Number(input.quantity ?? 1);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000000)
            throw new BusinessError('Jumlah paket tidak valid.');
        let snapshot = saved;
        if (!snapshot) {
            if (
                !['PCS', '~'].includes(product.unit_type) ||
                tracksStock(product) ||
                String(product.category).trim().toUpperCase() !== 'PELENGKAP'
            )
                throw new BusinessError(
                    'Produk induk paket harus kategori PELENGKAP, satuan PCS, dan Kelola stok dimatikan.'
                );
            const ids = [...new Set(definition.items.map((row) => Number(row.product_id)))],
                context = {
                    products: new Map(
                        (await this.bundles.model.productsByIds(this.store, ids)).map((row) => [
                            Number(row.product_id),
                            row,
                        ])
                    ),
                    parents: new Set(await this.bundles.model.parentIds(this.store, ids)),
                    variants: await this.variants.getByProducts(this.store, ids),
                    laser: await this.laser.getByStore(this.store, true),
                };
            const compiled = this.bundles.compile(definition, context),
                stock = {
                    products: {},
                    finishings: {},
                };
            for (const child of compiled) {
                if (child.variant)
                    child.variant = {
                        id: Number(child.variant.id),
                        options: child.variant.options,
                        label: child.variant.label,
                        price: Number(child.variant.price),
                        components: child.variant.components.map(({ recipe_id, ...row }) => row),
                        product_name: child.product.name,
                        category: child.product.category,
                        unit_type: child.product.unit_type || 'PCS',
                    };
                if (child.laser)
                    child.laser = Object.fromEntries(
                        [
                            'id',
                            'laser_product_id',
                            'laser_name',
                            'product_quantity',
                            'print_quantity',
                            'size',
                            'finishing_ids',
                            'finishing_names',
                        ].map((k) => [k, child.laser[k]])
                    );
                const item = await this.prepare(
                    {
                        bundle_child: 1,
                        order_id: input.order_id || 0,
                        product_id: child.product.product_id,
                        judul: child.product.name,
                        product_variant_id: child.variant?.id || 0,
                        laser_product_id: child.laser?.laser_product_id || 0,
                        size: child.size,
                        finishing: child.finishing,
                        quantity: child.quantity,
                        diskon: 0,
                    },
                    true
                );
                for (const [table, entries] of Object.entries(Tier.stock(item)))
                    for (const [id, factor] of Object.entries(entries))
                        stock[table][id] = (stock[table][id] || 0) + factor * child.quantity;
            }
            for (const table of ['products', 'finishings'])
                if (!Object.keys(stock[table]).length) stock[table] = [];
            snapshot = {
                id: Number(definition.id),
                price: Number(definition.price),
                items: compiled,
                stock,
            };
        }
        const discount = Number(input.diskon ?? 0);
        if (!Number.isFinite(discount) || discount < 0 || input.diskon === '')
            throw new BusinessError('Diskon paket tidak valid.');
        const normal = round(Math.max(0, snapshot.price - discount)),
            data = {
                rules: [],
                bundle: snapshot,
                measure: 'pcs',
                factor: 1,
                normal,
                base: snapshot.price,
                discount,
                stock: snapshot.stock,
            };
        return {
            order_id: integer(input.order_id),
            product_id: Number(product.product_id),
            product,
            judul: product.name,
            size: '-',
            quantity,
            unit: normal,
            amount: round(normal * quantity),
            stok_butuh: 0,
            finishing_str: '-',
            finishing_to_reduce: [],
            product_variant_id: null,
            product_variant_data: null,
            variant: null,
            product_finishing_price_id: null,
            is_laser_variant: false,
            laser_product_id: null,
            bundle_stock: snapshot.stock,
            tier_price_data: JSON.stringify(data),
        };
    }

    async handles(input) {
        if (!(await this.tiers.isAvailable())) return false;
        const product = integer(input.product_id),
            order = integer(input.order_id);
        return (
            !!(await this.bundles.model.find(this.store, product)) ||
            (await this.tiers.rules(this.store, product)).length > 0 ||
            (await this.tiers.model.getItems(this.store, order, product)).length > 0 ||
            (await new Promotion(this.db, this.schema).rulesForProducts(this.store, [product]))
                .length > 0 ||
            !!Number(input.product_variant_id) ||
            (await this.variants.getByProduct(this.store, product)).length > 0
        );
    }

    async total(order) {
        let total = 0;
        const groups = {};
        for (const row of await this.orders.getOrderItemsWithDetails(order)) {
            const outdoor =
                (row.category === 'OUTDOOR' ||
                    (row.category === 'SUBLIM' && productUnitType(row) === 'M2')) &&
                row.product_name !== 'ONEWAY';
            if (outdoor && !row.product_finishing_price_id && !Tier.hasPromotion(row)) {
                const variant = Variant.snapshot(row),
                    id = row.product_id + ':' + (variant?.id || 0),
                    group = (groups[id] ||= {
                        area: 0,
                        amount: 0,
                        base: Math.max(
                            Number(variant?.price ?? row.price) - Number(row.diskon || 0),
                            0
                        ),
                    });
                const m = String(row.size).match(/^([\d.]+)[xX]([\d.]+)$/);
                group.area += (m ? Number(m[1]) * Number(m[2]) : 0) * Number(row.quantity);
                group.amount += Number(row.amount);
            } else total += Number(row.amount);
        }
        for (const group of Object.values(groups))
            total +=
                group.area > 0 && group.area < 1
                    ? Math.max(group.amount / group.area, group.base)
                    : group.amount;
        const cents = moneyCents(total) || 0n;
        const result = Number(cents < 0n ? -((-cents + 49999n) / 50000n) : cents / 50000n) * 500;
        await this.orders.updateOrderTotal(order, result);
        return result;
    }

    async paymentStatus(order) {
        const [[paid]] = await this.db.query(
            'SELECT COALESCE(SUM(nominal),0) AS total FROM payment WHERE order_id=?',
            [order]
        );
        const total = Number(await this.orders.getOneValue(order, 'total'));
        await require('../models/Payment')
            .forConnection(this.db)
            .updateLastStatusPayment(order, Number(paid.total) >= total ? 'LUNAS' : 'DP');
    }

    async finish(order) {
        await this.total(order);
        await this.paymentStatus(order);
    }

    async save(input, editing = false) {
        const order = integer(input.order_id),
            id = integer(input.order_item_id);
        await this.ownedOrder(order, true);
        let old = id ? await this.orders.getOrderItem(id, this.store, true) : null;
        if (id && (!old || Number(old.order_id) !== order))
            throw new BusinessError('Item tidak ditemukan pada nota ini.');
        const modern = editing || input.item_type === 'finishing' || (await this.handles(input));
        if (modern && !(await this.tiers.isAvailable()))
            throw new BusinessError('Jalankan SQL product_price_tiers.sql terlebih dahulu.');
        const item = await this.prepare(input);
        if ((item.item_type !== 'finishing' && item.product_id < 1) || !item.judul)
            throw new BusinessError(
                modern ? 'Data item tidak lengkap.' : 'Data item tidak lengkap'
            );
        if (modern) {
            if (!old && item.tier_price_data && !Tier.snapshot(item)?.promotion) {
                const data = Tier.snapshot(item);
                for (const row of await this.tiers.model.getItems(
                    this.store,
                    order,
                    integer(item.product_id)
                )) {
                    if (
                        row.judul === item.judul &&
                        row.size === item.size &&
                        (row.product_variant_data ?? null) ===
                            (item.product_variant_data ?? null) &&
                        key(row.finishing) === key(item.finishing_str) &&
                        isDeepStrictEqual(Tier.snapshot(row), data)
                    ) {
                        old = row;
                        const qty = item.quantity;
                        item.quantity += Number(row.quantity);
                        item.stok_butuh = (item.stok_butuh / qty) * item.quantity;
                        for (const f of item.finishing_to_reduce)
                            f.qty = (f.qty / qty) * item.quantity;
                        item.amount = Tier.amount(data, item.unit, item.quantity);
                        break;
                    }
                }
            }
            await this.tiers.adjustStock(this.store, old, item);
            await this.tiers.model.saveItem(
                this.store,
                order,
                old?.order_item_id || 0,
                {
                    ...item,
                    unit: round(item.unit),
                    amount: round(item.amount),
                },
                !!old
            );
            await this.tiers.refresh(this.store, order);
            await this.finish(order);
            return {
                message: 'Item tersimpan dan perhitungan harga diperbarui.',
                modern: true,
                order,
            };
        }
        // Jalur nota lama tetap mempertahankan cara menggabungkan baris dan pesan sumber PHP.
        for (const [table, entries] of Object.entries(Tier.stock(item)))
            for (const [stockId, factor] of Object.entries(entries)) {
                const column = table === 'products' ? 'product_id' : 'finishing_id';
                const [[row]] = await this.db.query(
                    `SELECT stock FROM ${table} WHERE ${column}=? AND store_id=? FOR UPDATE`,
                    [stockId, this.store]
                );
                if (!row || Number(row.stock) < factor * item.quantity)
                    throw new BusinessError(
                        table === 'products'
                            ? 'Stock Barang Utama tidak mencukupi'
                            : 'Stock Finishing tidak mencukupi'
                    );
            }
        const existing = await this.orders.cekOrderItem(
            order,
            item.judul,
            item.finishing_str,
            item.size,
            item.product_finishing_price_id,
            item.product_id,
            item.unit,
            item.is_laser_variant,
            item.laser_product_id
        );
        if (existing)
            await this.orders.updateOrderItem({
                id: existing.order_item_id,
                quantity: Number(existing.quantity) + item.quantity,
                unit: round(item.unit),
                amount: round(item.unit * (Number(existing.quantity) + item.quantity)),
            });
        else
            await this.orders.createOrderItem({
                ...item,
                store_id: this.store,
                unit: round(item.unit),
                amount: round(item.amount),
            });
        await this.tiers.adjustStock(this.store, null, item);
        await this.finish(order);
        return {
            message: existing ? 'Item berhasil diperbarui.' : 'Item berhasil ditambahkan.',
            modern: false,
            order,
        };
    }

    async delete(id) {
        let row = await this.orders.getOrderItem(id, this.store);
        if (!row) {
            const e = new BusinessError('Item tidak ditemukan.');
            e.status = 404;
            throw e;
        }
        await this.ownedOrder(row.order_id, true);
        row = await this.orders.getOrderItem(id, this.store, true);
        if (!row) {
            const e = new BusinessError('Item tidak ditemukan.');
            e.status = 404;
            throw e;
        }
        const modern = !!row.tier_price_data;
        if (!modern && !(await this.tiers.model.getProduct(this.store, row.product_id))) {
            // Nota lama tetap mengembalikan finishing meskipun produk utamanya sudah dihapus.
            const size = String(row.size).match(/([\d.]+)x([\d.]+)/),
                pack = !!row.product_finishing_price_id;
            const finishing = await this.finishingData(
                row.finishing,
                pack ? 0 : Number(size?.[1] || 0),
                pack ? 0 : Number(size?.[2] || 0)
            );
            for (const entry of finishing.stocks)
                await this.db.query(
                    'UPDATE finishings SET stock=stock+? WHERE finishing_id=? AND store_id=?',
                    [entry.qty * Number(row.quantity), entry.finishing_id, this.store]
                );
        } else await this.tiers.adjustStock(this.store, row, null);
        await this.orders.deleteOrderItem(id, this.store);
        if (modern) {
            await this.tiers.refresh(this.store, row.order_id);
            await this.finish(row.order_id);
        } else await this.total(row.order_id);
        return {
            order: row.order_id,
            modern,
            message: modern
                ? 'Item dihapus, stok dan harga bertingkat diperbarui.'
                : 'Item berhasil dihapus dan stok dikembalikan.',
        };
    }
}

module.exports = OrderItemController;
