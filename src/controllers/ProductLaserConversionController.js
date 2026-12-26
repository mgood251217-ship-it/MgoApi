const ProductLaserConversionRequest = require('../requests/ProductLaserConversionRequest');
const ProductLaserConversion = require('../models/ProductLaserConversion');
const ProductFinishing = require('../models/ProductFinishing');

class ProductLaserConversionController {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
        this.model = ProductLaserConversion;
        this.finishings = ProductFinishing;
    }

    static finishingIds(value) {
        return ProductLaserConversionRequest.finishingIds(value);
    }

    static normalizeSize(size) {
        return ProductLaserConversionRequest.normalizeSize(size);
    }

    static printQuantity(quantity, rule) {
        const total =
                BigInt(Math.max(0, Math.trunc(Number(quantity)))) * BigInt(rule.print_quantity),
            denominator = BigInt(rule.product_quantity);
        return Number(total / denominator + (total % denominator ? 1n : 0n));
    }

    countsForProducts(store, ids) {
        return this.model.countsForProducts(store, ids, this.db, this.schema);
    }

    async resolve(store, product, size, finishing, material = 0) {
        const BusinessError = require('../utils/BusinessError');
        ProductLaserConversionRequest.validate(material, finishing);
        const rules = (await this.getByStore(store)).filter(
            (row) => Number(row.product_id) === Number(product)
        );
        if (!rules.length && !Number(material)) return null;
        const valid = rules.filter(
            (row) =>
                Number(row.valid) &&
                (!Number(material) || Number(row.laser_product_id) === Number(material))
        );
        const matched = valid.filter(
            (row) =>
                ProductLaserConversionController.normalizeSize(row.size).toLowerCase() ===
                    ProductLaserConversionController.normalizeSize(size).toLowerCase() &&
                String(ProductLaserConversionController.finishingIds(row.finishing_ids)) ===
                    String(ProductLaserConversionController.finishingIds(finishing))
        );
        const legacy = !(await this.model.hasVariants(this.db, this.schema))
            ? valid.filter(
                  (row) => row.price === null && row.size === '' && row.finishing_ids === ''
              )
            : [];
        const result = matched.length
            ? matched.length === 1
                ? matched[0]
                : null
            : legacy.length === 1
              ? legacy[0]
              : null;
        if (!result)
            throw new BusinessError(
                'Pilih kombinasi bahan, ukuran, dan finishing yang tersedia. Jika pilihan bahan belum muncul, perbarui aplikasi.'
            );
        return result;
    }

    async getByStore(store, validOnly = false) {
        const rows = await this.model.getByStore(store, this.db, this.schema);
        if (!rows.length) return rows;
        const allowed = await this.finishings.allowedIdsByProducts(
            store,
            rows.map((row) => row.product_id),
            this.db,
            this.schema
        );
        const names = new Map(
            (await this.model.getFinishings(store, this.db)).map((row) => [
                Number(row.finishing_id),
                row,
            ])
        );
        const legacy = !(await this.model.hasVariants(this.db, this.schema));
        for (const row of rows) {
            row.legacy_fallback = legacy;
            row.finishing_names = ProductLaserConversionController.finishingIds(row.finishing_ids)
                .map((id) => {
                    if (!names.has(id) || !(allowed[row.product_id] || []).includes(id))
                        row.valid = 0;
                    return names.get(id)?.name || `Finishing tidak tersedia (#${id})`;
                })
                .join(', ');
        }
        return validOnly ? rows.filter((row) => Number(row.valid) === 1) : rows;
    }

    hasOrderMaterials() {
        return this.model.hasOrderMaterials(this.db, this.schema);
    }

    static matchRule(rules, size, finishing, allowLegacyFallback = true, material = 0) {
        const normalized = this.normalizeSize(size).toLowerCase(),
            ids = String(this.finishingIds(finishing)),
            matches = [],
            legacy = [];
        for (const rule of rules) {
            if (
                !Number(rule.valid) ||
                (Number(material) && Number(rule.laser_product_id) !== Number(material))
            )
                continue;
            if (
                this.normalizeSize(rule.size).toLowerCase() === normalized &&
                String(this.finishingIds(rule.finishing_ids)) === ids
            )
                matches.push(rule);
            if (
                allowLegacyFallback &&
                rule.price === null &&
                rule.size === '' &&
                rule.finishing_ids === ''
            )
                legacy.push(rule);
        }
        return matches.length
            ? matches.length === 1
                ? matches[0]
                : null
            : legacy.length === 1
              ? legacy[0]
              : null;
    }
}

module.exports = ProductLaserConversionController;
