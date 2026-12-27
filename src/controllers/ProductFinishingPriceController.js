const ProductFinishingPrice = require('../models/ProductFinishingPrice');
const ProductFinishing = require('../models/ProductFinishing');
const { productUnitType } = require('../utils/productStock');

const ProductFinishingPriceController = {
    create(db, schema) {
        const controller = Object.create(ProductFinishingPriceController);
        Object.assign(controller, {
            db,
            schema,
            model: ProductFinishingPrice,
            finishings: ProductFinishing,
        });
        return controller;
    },

    countsForProducts(store, ids) {
        return this.model.countsForProducts(store, ids, this.schema);
    },

    requiresDimensions(product) {
        return (
            ['INDOOR', 'OUTDOOR'].includes(
                String(product.category || '')
                    .trim()
                    .toUpperCase()
            ) && productUnitType(product) === 'M2'
        );
    },

    supportsDimensions(product) {
        return (
            this.requiresDimensions(product) ||
            (String(product.category || '')
                .trim()
                .toUpperCase() === 'LASER A3' &&
                ['PCS', '~'].includes(product.unit_type))
        );
    },

    async getByStore(store, category = 0, validOnly = true) {
        const rows = await this.model.getByStore(store, category, this.schema);
        const allowed = await this.finishings.allowedIdsByProducts(
            store,
            rows.map((row) => row.product_id),
            this.schema
        );
        for (const row of rows)
            row.valid = Number(
                Number(row.valid) === 1 &&
                    (allowed[row.product_id] || []).includes(Number(row.finishing_id))
            );
        return validOnly ? rows.filter((row) => row.valid) : rows;
    },

    calculate(rule, quantity, discount = 0) {
        const unit = Math.max(0, Number(rule.price) - Math.max(0, discount));
        return {
            unit,
            amount: unit * quantity,
            size:
                Number(rule.panjang) > 0 && Number(rule.lebar) > 0
                    ? Number(rule.panjang) + 'x' + Number(rule.lebar)
                    : '-',
        };
    },

    async resolve(store, product, finishing, length, width) {
        const BusinessError = require('../utils/BusinessError');
        const ids = [
            ...new Set(
                String(finishing)
                    .split(',')
                    .map((value) => parseInt(value, 10) || 0)
                    .filter(Boolean)
            ),
        ];
        if (!ids.length) return null;
        if ((await this.finishings.finishingsByIds(store, ids)).length !== ids.length)
            throw new BusinessError('Finishing tidak ditemukan pada toko ini.');
        const rules = (await this.getByStore(store, 0, false)).filter((row) =>
            ids.includes(Number(row.finishing_id))
        );
        if (!rules.length) {
            const [unmapped] = await this.db.query(
                "SELECT finishing_id FROM finishings WHERE store_id=? AND UPPER(TRIM(name)) IN ('XBANNER','ROLLUP') AND price=0",
                [store]
            );
            if (unmapped.some((row) => ids.includes(Number(row.finishing_id))))
                throw new BusinessError(
                    'Harga paket di toko ini belum dipetakan. Atur melalui Center terlebih dahulu.'
                );
            return null;
        }
        if (ids.length !== 1)
            throw new BusinessError('Untuk paket ini, pilih satu finishing paket saja.');
        const rule = rules.find(
            (row) =>
                Number(row.product_id) === Number(product) &&
                Number(row.valid) === 1 &&
                ((!Number(row.requires_size) &&
                    String(row.category).trim().toUpperCase() !== 'LASER A3') ||
                    (Math.abs(Number(row.panjang) - length) < 0.00001 &&
                        Math.abs(Number(row.lebar) - width) < 0.00001))
        );
        if (!rule)
            throw new BusinessError(
                'Paket belum tersedia untuk bahan dan ukuran ini. Pilih ukuran paket yang tersedia.'
            );
        return rule;
    },
};

module.exports = ProductFinishingPriceController;
