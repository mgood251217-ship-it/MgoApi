const ProductPriceTier = require('../models/ProductPriceTier');
const Variant = require('./ProductVariantController');
const Promotion = require('../models/ProductPromotion');
const Package = require('./ProductFinishingPriceController');
const Laser = require('./ProductLaserConversionController');
const {
    productUnitType,
    tracksStock,
    finishingUsesLegacyLength,
} = require('../utils/productStock');
const { round, json, key, number, integer } = require('../utils/orderValues');
const BusinessError = require('../utils/BusinessError');

class ProductPriceTierController {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
        this.model = ProductPriceTier;
    }

    isAvailable() {
        return this.model.isAvailable(this.db, this.schema);
    }

    rulesForProducts(store, ids) {
        return this.model.rulesForProducts(store, ids, this.db, this.schema);
    }

    rulesForVariants(store, product) {
        return this.model.rulesForVariants(store, product, this.db, this.schema);
    }

    rules(store, product, variant = 0) {
        return this.model.rules(store, product, variant, this.db, this.schema);
    }

    static isWeightMaterial(product) {
        const unit = productUnitType(product);
        return (
            unit === 'KG' ||
            (unit === 'PCS' &&
                String(product.name || product.product_name || product.judul || '')
                    .toUpperCase()
                    .includes('BAHAN'))
        );
    }

    static usesTime(product) {
        return (
            productUnitType(product) === 'MENIT' ||
            (['PCS', '~'].includes(productUnitType(product)) &&
                String(product.category || '')
                    .trim()
                    .toUpperCase() === 'JASA' &&
                ['SETTING', 'POTONG AKRILIK'].includes(
                    String(product.name || product.product_name || product.judul || '')
                        .trim()
                        .toUpperCase()
                ))
        );
    }

    static measure(product) {
        const unit = productUnitType(product);
        if (this.usesTime(product)) return null;
        if (['PCS', '~'].includes(unit)) return 'pcs';
        if (unit === 'CM2') return 'cm2';
        if (
            unit === 'M2' &&
            !['DTF', 'DTF UV'].includes(
                String(product.category || '')
                    .trim()
                    .toUpperCase()
            )
        )
            return 'm2';
        return null;
    }

    static choose(rules, quantity) {
        return rules.reduce(
            (selected, rule) =>
                round(quantity, 8) > Number(rule.quantity_above) &&
                (!selected || Number(rule.quantity_above) > Number(selected.quantity_above))
                    ? rule
                    : selected,
            null
        );
    }

    static weightFromSize(size) {
        const m = String(size)
            .trim()
            .match(/^(\d+(?:\.\d+)?)(?:\s*KG)?$/i);
        return m ? Number(m[1]) : 0;
    }

    static weightInput(product, value, size) {
        const weight = number(value) > 0 ? number(value) : this.weightFromSize(size);
        if (
            String(product.unit_type).trim().toUpperCase() === 'KG' &&
            (!Number.isFinite(weight) || weight <= 0)
        )
            throw new BusinessError('Berat harus lebih dari 0 kg.');
        return weight;
    }

    static timeFromSize(size) {
        const both = String(size)
            .trim()
            .match(/^(\d+(?:\.\d+)?)\s*Jam\s+(\d+(?:\.\d+)?)\s*Menit$/i);
        if (both) return Number(both[1]) * 60 + Number(both[2]);
        const m = String(size)
            .trim()
            .match(/^(\d+(?:\.\d+)?)(?:\s*Menit)?$/i);
        return m ? Number(m[1]) : 0;
    }

    static unitLabel(measure) {
        return (
            {
                m2: 'm²',
                cm2: 'cm²',
                pcs: 'pcs',
            }[measure] || 'pcs'
        );
    }

    static minimumAmount(product) {
        return String(product.category).trim().toUpperCase() === 'AKRILIK' &&
            String(product.name).trim().toUpperCase() === 'PRINT UV'
            ? 7500
            : 0;
    }

    static snapshot(row) {
        if (!row?.tier_price_data) return null;
        const data = json(row.tier_price_data);
        if (
            !data ||
            (!data.rules?.length &&
                !data.promotion &&
                !data.variant &&
                !data.bundle &&
                !data.migration_product_ids?.length &&
                !data.standalone_finishing) ||
            ['factor', 'normal', 'base', 'stock'].some((k) => data[k] == null)
        )
            throw Error('Data aturan harga pada item tidak lengkap.');
        return data;
    }

    static hasPromotion(row) {
        return !!this.snapshot(row)?.promotion;
    }

    static stock(item) {
        if (item.bundle_stock) return item.bundle_stock;
        const products = {},
            finishings = {},
            qty = Math.max(1, integer(item.quantity));
        if (tracksStock(item.product)) products[item.product_id] = round(item.stok_butuh / qty, 8);
        for (const row of item.finishing_to_reduce)
            finishings[row.finishing_id] = round(row.qty / qty, 8);
        return {
            products: Object.keys(products).length ? products : [],
            finishings: Object.keys(finishings).length ? finishings : [],
        };
    }

    static unit(data, rule) {
        return round(
            Math.max(
                0,
                Number(data.normal) +
                    (rule ? Number(data.factor) * (Number(rule.price) - Number(data.base)) : 0)
            )
        );
    }

    static amount(data, unit, qty) {
        if (data.promotion) qty = Promotion.calculate(data.promotion, qty).paid_quantity;
        return round(Math.max(unit * qty, Number(data.minimum_amount || 0)));
    }

    static group(row, data) {
        return (
            row.product_id +
            ':' +
            (data.variant_tiers ? Number(row.product_variant_id ?? data.variant) : 0)
        );
    }

    async preview(item, product, store, input, discount, special = false) {
        if (!(await this.isAvailable())) return;
        const measure = ProductPriceTierController.measure(product),
            weight = number(input.kiloan) || ProductPriceTierController.weightFromSize(item.size),
            weightBased = ProductPriceTierController.isWeightMaterial(product) && weight > 0;
        let rows = await this.model.getItems(
                store,
                item.order_id,
                item.product_id,
                this.db,
                this.schema
            ),
            migrated = null,
            migrationSources = [];
        for (const row of rows)
            if (Number(row.order_item_id) === Number(input.order_item_id || 0)) {
                const saved = ProductPriceTierController.snapshot(row);
                if (saved.migration_product_ids?.length) {
                    migrationSources = saved.migration_product_ids;
                    if (
                        Number(row.product_variant_id || 0) === Number(item.product_variant_id || 0)
                    ) {
                        migrated = {
                            row,
                            data: saved,
                        };
                        discount = Math.max(0, number(input.diskon ?? saved.discount ?? 0));
                    }
                }
            }
        rows = rows.filter(
            (row) => Number(row.product_variant_id || 0) === Number(item.product_variant_id || 0)
        );
        const first = rows.length ? ProductPriceTierController.snapshot(rows[0]) : null;
        let promotion = migrated
            ? (migrated.data.promotion ?? null)
            : first
              ? (first.promotion ?? null)
              : (
                    await Promotion.rulesForProducts(store, [item.product_id], this.db, this.schema)
                )[0] || null;
        if (promotion) {
            const { product_id, ...rule } = promotion;
            promotion = rule;
        }
        const make = (rules, factor = 1) => {
            const data = {
                rules,
                measure,
                factor,
                normal: round(item.unit),
                base: Number(product.price),
                discount: Number(discount),
                stock: ProductPriceTierController.stock(item),
            };
            const minimum = ProductPriceTierController.minimumAmount(product);
            if (minimum) data.minimum_amount = minimum;
            if (migrationSources.length) data.migration_product_ids = migrationSources;
            return data;
        };
        const same = (row) =>
            row.size === item.size &&
            key(row.finishing) === key(item.finishing_str) &&
            (row.laser_product_id ?? null) == (item.laser_product_id ?? null) &&
            (row.product_finishing_price_id ?? null) == (item.product_finishing_price_id ?? null);
        if (promotion && Promotion.eligible(product) && !weightBased) {
            const data = {
                rules: [],
                promotion,
                measure: 'pcs',
                factor: 1,
                normal: round(item.unit),
                base: Number(product.price),
                discount: Number(discount),
                stock: ProductPriceTierController.stock(item),
            };
            if (ProductPriceTierController.minimumAmount(product))
                data.minimum_amount = ProductPriceTierController.minimumAmount(product);
            if (migrationSources.length) data.migration_product_ids = migrationSources;
            for (const row of rows)
                if (Number(row.order_item_id) === Number(input.order_item_id || 0) && same(row)) {
                    const saved = ProductPriceTierController.snapshot(row);
                    data.base = saved.base;
                    data.normal = round(
                        Math.max(0, saved.normal + (saved.discount || 0) - discount)
                    );
                }
            item.tier_price_data = JSON.stringify(data);
            item.unit = data.normal;
            item.amount = ProductPriceTierController.amount(data, item.unit, item.quantity);
            item.promotion = Promotion.calculate(promotion, item.quantity);
            return;
        }
        const variantRules = item.variant
            ? first
                ? first.rules || []
                : await this.rules(store, item.product_id, item.variant.id)
            : null;
        const useVariantTiers =
            variantRules?.length &&
            (!first || first.variant_tiers) &&
            measure &&
            !special &&
            !weightBased;
        if (item.variant && !useVariantTiers) {
            const data = make([], weightBased ? weight : 1);
            data.variant = Number(item.variant.id);
            if (migrated && same(migrated.row)) {
                const saved = migrated.data,
                    factor = weightBased
                        ? ProductPriceTierController.weightFromSize(migrated.row.size)
                        : Number(saved.factor ?? 1);
                data.normal = round(
                    Math.max(0, saved.normal + factor * ((saved.discount || 0) - discount))
                );
                item.unit = data.normal;
                item.amount = ProductPriceTierController.amount(data, item.unit, item.quantity);
            }
            item.tier_price_data = JSON.stringify(data);
            return;
        }
        if (!measure || special || weightBased || first?.promotion) return;
        const factor = ['m2', 'cm2'].includes(measure)
            ? round(number(input.panjang) * number(input.lebar), 8)
            : 1;
        if (factor <= 0) return;
        const rules =
            variantRules ?? (first ? first.rules : await this.rules(store, item.product_id));
        if (!rules.length) return;
        const data = make(rules, factor);
        if (useVariantTiers) {
            data.variant = Number(item.variant.id);
            data.variant_tiers = true;
        }
        let total = factor * item.quantity;
        for (const row of rows) {
            const saved = ProductPriceTierController.snapshot(row);
            if (Number(row.order_item_id) === Number(input.order_item_id || 0)) {
                if (
                    row.size === item.size &&
                    key(row.finishing) === key(item.finishing_str) &&
                    Math.abs(saved.factor - factor) < 0.00001
                ) {
                    data.base = saved.base;
                    data.normal = saved.normal + factor * ((saved.discount || 0) - discount);
                }
            } else total += Number(saved.factor) * Number(row.quantity);
        }
        const rule = ProductPriceTierController.choose(rules, total);
        item.tier_price_data = JSON.stringify(data);
        item.unit = ProductPriceTierController.unit(data, rule);
        item.amount = ProductPriceTierController.amount(data, item.unit, item.quantity);
        item.tier_pricing = {
            quantity: round(total, 8),
            measure,
            unit_label: ProductPriceTierController.unitLabel(measure),
            quantity_above: rule?.quantity_above ?? null,
            price: rule?.price ?? null,
        };
    }

    async legacyStock(row) {
        const product = await this.model.getProduct(row.store_id, row.product_id, this.db),
            products = {},
            finishings = {};
        if (!product)
            return {
                products: [],
                finishings: [],
            };
        const size =
            String(product.category).trim().toUpperCase() !== 'ANEKA CETAK'
                ? String(row.size).match(/^([\d.]+)x([\d.]+)$/i)
                : null;
        const length = size ? Number(size[1]) : 0,
            area = size ? length * Number(size[2]) : 0,
            pack = !!row.product_finishing_price_id;
        let factor = area > 0 ? area : 1;
        if (pack && !Package.requiresDimensions(product)) factor = 1;
        else if (['DTF', 'DTF UV'].includes(String(product.category).toUpperCase()) && length > 0)
            factor = length;
        else if (ProductPriceTierController.weightFromSize(row.size))
            factor = ProductPriceTierController.weightFromSize(row.size);
        if (tracksStock(product)) products[row.product_id] = factor;
        for (const id of Laser.finishingIds(row.finishing)) {
            const finishing = await this.model.getFinishing(row.store_id, id, this.db);
            if (finishing && tracksStock(finishing))
                finishings[id] = pack ? 1 : area > 0 ? area : 1;
        }
        return {
            products: Object.keys(products).length ? products : [],
            finishings: Object.keys(finishings).length ? finishings : [],
        };
    }

    async adjustStock(store, old, item) {
        const delta = {
            products: {},
            finishings: {},
        };
        if (old) {
            const stock =
                ProductPriceTierController.snapshot(old)?.stock ?? (await this.legacyStock(old));
            for (const table of ['products', 'finishings'])
                for (const [id, factor] of Object.entries(stock[table] || {}))
                    delta[table][id] = factor * Number(old.quantity);
        }
        if (item)
            for (const [table, entries] of Object.entries(ProductPriceTierController.stock(item)))
                for (const [id, factor] of Object.entries(entries))
                    delta[table][id] = (delta[table][id] || 0) - factor * item.quantity;
        for (const [table, entries] of Object.entries(delta))
            for (const id of Object.keys(entries).sort((a, b) => Number(a) - Number(b))) {
                const value = entries[id];
                if (Math.abs(value) < 0.000001) continue;
                const column = table === 'products' ? 'product_id' : 'finishing_id';
                const [[row]] = await this.db.query(
                    `SELECT * FROM ${table} WHERE ${column}=? AND store_id=? FOR UPDATE`,
                    [id, store]
                );
                if (!row && value > 0) continue;
                if (row && !tracksStock(row)) continue;
                if (!row || (value < 0 && Number(row.stock) + value < -0.00001))
                    throw new BusinessError('Stok bahan atau finishing tidak mencukupi.');
                await this.db.query(
                    `UPDATE ${table} SET stock=stock+? WHERE ${column}=? AND store_id=?`,
                    [value, id, store]
                );
            }
    }

    async refresh(store, order) {
        const groups = {};
        for (const row of await this.model.getItems(store, order, 0, this.db, this.schema)) {
            const data = ProductPriceTierController.snapshot(row);
            if (
                data.standalone_finishing ||
                data.promotion ||
                (data.variant && !data.variant_tiers)
            ) {
                await this.db.query(
                    'UPDATE order_items SET amount=? WHERE order_item_id=? AND store_id=?',
                    [
                        ProductPriceTierController.amount(
                            data,
                            Number(row.unit),
                            Number(row.quantity)
                        ),
                        row.order_item_id,
                        store,
                    ]
                );
            } else (groups[ProductPriceTierController.group(row, data)] ||= []).push(row);
        }
        for (const rows of Object.values(groups)) {
            const total = rows.reduce(
                    (sum, row) =>
                        sum +
                        ProductPriceTierController.snapshot(row).factor * Number(row.quantity),
                    0
                ),
                rule = ProductPriceTierController.choose(
                    ProductPriceTierController.snapshot(rows[0]).rules,
                    total
                );
            for (const row of rows) {
                const data = ProductPriceTierController.snapshot(row),
                    unit = ProductPriceTierController.unit(data, rule);
                await this.db.query(
                    'UPDATE order_items SET unit=?,amount=? WHERE order_item_id=? AND store_id=?',
                    [
                        unit,
                        ProductPriceTierController.amount(data, unit, Number(row.quantity)),
                        row.order_item_id,
                        store,
                    ]
                );
            }
        }
    }

    static describe(items, unitSchema = 0) {
        const totals = {};
        for (const row of items) {
            const saved = this.snapshot(row);
            if (saved?.rules?.length && (!saved.variant || saved.variant_tiers)) {
                const group = this.group(row, saved);
                totals[group] = (totals[group] || 0) + saved.factor * Number(row.quantity);
            }
        }
        for (const row of items) {
            if (this.usesTime(row)) row.waktu = this.timeFromSize(row.size || '');
            if (this.isWeightMaterial(row)) row.kiloan = this.weightFromSize(row.size || '');
            const saved = this.snapshot(row);
            row.bundle = saved?.bundle ?? null;
            row.tier_pricing = null;
            row.promotion = null;
            if (saved) {
                row.diskon = saved.discount ?? 0;
                if (Variant.usesLegacyHourlyRate(row)) row.diskon = round(row.diskon / 60);
                if (saved.promotion)
                    row.promotion = Promotion.calculate(saved.promotion, Number(row.quantity));
                else if (saved.rules?.length && (!saved.variant || saved.variant_tiers)) {
                    const qty = round(totals[this.group(row, saved)], 8),
                        rule = this.choose(saved.rules, qty);
                    row.tier_pricing = {
                        quantity: qty,
                        measure: saved.measure,
                        unit_label: this.unitLabel(saved.measure),
                        quantity_above: rule?.quantity_above ?? null,
                        price: rule?.price ?? null,
                    };
                }
            }
            if (saved?.standalone_finishing) {
                const f = saved.standalone_finishing;
                row.item_type = 'finishing';
                row.finishing_id = Number(f.id);
                row.judul = row.product_name = f.name;
                row.category = 'FINISHING';
                const legacy = finishingUsesLegacyLength(f, row.size || '');
                row.finishing_measure = legacy
                    ? 'length'
                    : ['M2', 'CM2'].includes(productUnitType(f))
                      ? 'area'
                      : 'pcs';
                row.unit_type = unitSchema >= 4 || legacy ? f.unit_type : productUnitType(f);
                if (legacy && unitSchema < 4) row.lebar = 1;
                row.price = f.price;
                row.finishing_names = '';
            }
            delete row.tier_price_data;
        }
        return Variant.describe(items);
    }
}

module.exports = ProductPriceTierController;
