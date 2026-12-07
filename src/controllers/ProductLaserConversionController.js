const ProductLaserConversion = require('../models/ProductLaserConversion');
const ProductFinishing = require('../models/ProductFinishing');

class ProductLaserConversionController {
    constructor(db, schema) {
        this.model = new ProductLaserConversion(db, schema);
        this.finishings = new ProductFinishing(db, schema);
    }

    static finishingIds(value) {
        return [
            ...new Set(
                String(value || '')
                    .split(',')
                    .map(Number)
                    .filter((id) => Number.isInteger(id) && id > 0)
            ),
        ].sort((a, b) => a - b);
    }

    static normalizeSize(size) {
        const text = String(size || '')
            .replace(/[\s\p{Z}]+/gu, ' ')
            .trim();
        return text === '-' ? '' : text;
    }

    static printQuantity(quantity, rule) {
        const total =
                BigInt(Math.max(0, Math.trunc(Number(quantity)))) * BigInt(rule.print_quantity),
            denominator = BigInt(rule.product_quantity);
        return Number(total / denominator + (total % denominator ? 1n : 0n));
    }

    countsForProducts(store, ids) {
        return this.model.countsForProducts(store, ids);
    }

    async resolve(store, product, size, finishing, material = 0) {
        const BusinessError = require('../utils/BusinessError');
        if (
            !['number', 'string'].includes(typeof material) ||
            !/^\d+$/.test(String(material)) ||
            Number(material) > 2147483647
        )
            throw new BusinessError('Pilihan bahan tidak valid.');
        if (!/^(?:-|\d+(?:,\d+)*)?$/.test(String(finishing).trim()))
            throw new BusinessError('Pilihan finishing tidak valid.');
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
        const legacy = !(await this.model.hasVariants())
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
        const rows = await this.model.getByStore(store);
        if (!rows.length) return rows;
        const allowed = await this.finishings.allowedIdsByProducts(
            store,
            rows.map((row) => row.product_id)
        );
        const names = new Map(
            (await this.model.getFinishings(store)).map((row) => [Number(row.finishing_id), row])
        );
        const legacy = !(await this.model.hasVariants());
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
        return this.model.hasOrderMaterials();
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
