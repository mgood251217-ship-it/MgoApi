const ProductVariantRequest = require('../requests/ProductVariantRequest');
const ProductVariant = require('../models/ProductVariant');
const Order = require('../models/Order');
const ProductionComponent = require('../models/ProductionComponent');
const BusinessError = require('../utils/BusinessError');
const { json, round } = require('../utils/orderValues');

class ProductVariantController {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
        this.model = ProductVariant;
        this.components = ProductionComponent;
    }

    isAvailable() {
        return this.model.isAvailable(this.db, this.schema);
    }

    async getByProducts(store, ids) {
        ids = [...new Set(ids.map(Number))];
        if (!ids.length || !(await this.isAvailable())) return {};
        const rows = await this.model.getByProducts(store, ids, this.db, this.schema);
        const masters = await this.components.isAvailable(this.db, this.schema);
        const names = new Map(
            masters
                ? (await this.components.getByStore(store, this.db, this.schema)).map((row) => [
                      Number(row.id),
                      row.name,
                  ])
                : []
        );
        const byVariant = {};
        for (const row of await this.model.getComponentsByProducts(store, ids, masters, this.db)) {
            const component = {
                name: names.get(Number(row.component_id)) ?? row.name,
                quantity: Number(row.quantity),
                recipe_id: Number(row.recipe_id),
            };
            if (Number(row.component_id)) component.component_id = Number(row.component_id);
            (byVariant[row.variant_id] ||= []).push(component);
        }
        const result = {};
        for (const row of rows) {
            row.options =
                typeof row.options_json === 'string'
                    ? JSON.parse(row.options_json)
                    : row.options_json;
            row.label = Object.values(row.options).join(' / ');
            row.components = byVariant[row.id] || [];
            delete row.options_json;
            delete row.combination_key;
            (result[row.product_id] ||= []).push(row);
        }
        return result;
    }

    async getByProduct(store, product) {
        return (await this.getByProducts(store, [product]))[product] || [];
    }

    static usesLegacyHourlyRate(row, data = json(row.product_variant_data || 'null')) {
        return (
            (row.variant_unit_type ?? row.unit_type) === 'MENIT' &&
            ['PCS', '~'].includes(data?.unit_type) &&
            String(data.category).trim().toUpperCase() === 'JASA' &&
            String(row.variant_product_name ?? row.product_name ?? row.judul ?? '')
                .trim()
                .toUpperCase() === 'SETTING'
        );
    }

    static snapshot(row) {
        if (!row.product_variant_data) return null;
        const data = json(row.product_variant_data);
        if (!Array.isArray(data?.components))
            throw Error('Data komponen varian pada nota tidak lengkap.');
        const id = Number(row.product_variant_id ?? data.id ?? 0);
        if (!id) return null;
        const options =
            row.variant_options_json != null
                ? json(row.variant_options_json)
                : (data.options ?? data.legacy_options ?? []);
        const pricing = json(row.tier_price_data || '{}'),
            legacy = this.usesLegacyHourlyRate(row, data);
        let price = Number(
            pricing.base ?? data.price ?? row.variant_master_price ?? row.price ?? row.unit ?? 0
        );
        if (legacy && (pricing.base != null || data.price != null)) price = round(price / 60);
        return {
            id,
            options,
            label: Object.values(options).length
                ? Object.values(options).join(' / ')
                : (data.label ?? 'Varian #' + id),
            price,
            components: data.components,
            product_name:
                row.variant_product_name ??
                data.product_name ??
                row.product_name ??
                'Produk #' + (row.product_id || 0),
            category: data.category ?? row.variant_category_name ?? row.category ?? '',
            unit_type: legacy
                ? 'MENIT'
                : (data.unit_type ?? row.current_unit_type ?? row.unit_type ?? 'PCS'),
            _legacy_options: data.legacy_options ?? data.options ?? options,
        };
    }

    static productionData(variant) {
        const data = {
            components: variant.components,
            category: variant.category,
            unit_type: variant.unit_type || 'PCS',
        };
        if (variant.components.some((row) => !row.component_id))
            data.legacy_options = variant._legacy_options ?? variant.options;
        return data;
    }

    static describe(rows) {
        return rows.map((row) => {
            row.variant = this.snapshot(row);
            row.product_variant_id ??= null;
            if (row.variant) delete row.variant._legacy_options;
            for (const field of [
                'product_variant_data',
                'variant_options_json',
                'variant_master_price',
                'variant_product_name',
                'variant_unit_type',
                'variant_category_name',
            ])
                delete row[field];
            return row;
        });
    }

    async resolve(store, product, input) {
        const id = ProductVariantRequest.validate(input);
        if (!(await this.isAvailable())) {
            if (id) throw new BusinessError('Jalankan SQL product_variants.sql terlebih dahulu.');
            return null;
        }
        if (Number(input.order_item_id)) {
            const old = (
                await Order.getOrderItemsWithDetails(
                    Number(input.order_id || 0),
                    this.db,
                    this.schema
                )
            ).find(
                (row) =>
                    Number(row.order_item_id) === Number(input.order_item_id) &&
                    Number(row.store_id) === Number(store) &&
                    Number(row.product_id) === Number(product.product_id)
            );
            if (old && Number(old.product_variant_id || 0) === id) {
                const saved = ProductVariantController.snapshot(old);
                if (saved) return saved;
                if (!id) return null;
            }
            if (old?.product_variant_id && !id)
                throw new BusinessError(
                    'Item ini memakai varian. Pilih varian sesuai nota atau perbarui aplikasi.'
                );
        }
        const variants = await this.getByProduct(store, product.product_id),
            variant = variants.find((row) => Number(row.id) === id);
        if (!variant) {
            if (id || variants.length)
                throw new BusinessError(
                    'Pilih kombinasi varian yang tersedia. Jika pilihan varian belum muncul, perbarui aplikasi atau muat ulang data.'
                );
            return null;
        }
        return {
            id,
            options: variant.options,
            label: variant.label,
            price: Number(variant.price),
            components: variant.components.map(({ recipe_id, ...component }) => component),
            product_name: product.name,
            category: product.category,
            unit_type: product.unit_type || 'PCS',
        };
    }

    async productionRows(
        store,
        start,
        end,
        category = null,
        includeDefault = false,
        unitTypes = null
    ) {
        if (!(await this.isAvailable())) return [];
        const hasMasters = await this.components.isAvailable(this.db, this.schema),
            masters = new Map(
                (await this.components.getByStore(store, this.db, this.schema)).map((row) => [
                    Number(row.id),
                    row.name,
                ])
            );
        const categories =
                category === null
                    ? null
                    : [category].flat().map((name) => String(name).trim().toUpperCase()),
            units =
                unitTypes === null
                    ? null
                    : [unitTypes].flat().map((unit) => String(unit).trim().toUpperCase()),
            totals = new Map();
        for (const row of await this.model.getProductionRows(
            store,
            start,
            end,
            units !== null,
            this.db
        )) {
            const saved = ProductVariantController.snapshot(row);
            let savedCategory = String(saved.category).trim().toUpperCase();
            if (['JERSEY', 'PAKAIAN'].includes(savedCategory)) savedCategory = 'TEKSTIL';
            if (categories !== null && !categories.includes(savedCategory)) continue;
            const unit = row.current_unit_type ?? saved.unit_type ?? 'PCS';
            if (units !== null && !units.includes(String(unit).trim().toUpperCase())) continue;
            const useDefault = !saved.components.length && includeDefault,
                components = useDefault
                    ? [
                          {
                              name: saved.product_name + ' - ' + saved.label,
                              quantity: 1,
                          },
                      ]
                    : saved.components;
            for (const component of components) {
                const id = Number(component.component_id || 0),
                    legacy = JSON.stringify([
                        Number(saved.id),
                        saved._legacy_options ?? saved.options,
                        component.name,
                    ]);
                const key = id
                    ? 'component:' + id
                    : hasMasters
                      ? 'legacy:' + legacy
                      : 'name:' + component.name;
                let name = masters.get(id) ?? component.name;
                if (hasMasters && !id && !useDefault)
                    name +=
                        ' - ' + saved.product_name + ' / ' + saved.label + ' (belum dihubungkan)';
                if (!totals.has(key))
                    totals.set(key, {
                        component_id: id || null,
                        name,
                        total_qty: 0,
                    });
                const result = totals.get(key);
                result.total_qty = round(
                    result.total_qty +
                        Number(component.quantity) * Math.trunc(Number(row.quantity)),
                    4
                );
            }
        }
        return [...totals.values()];
    }
}

module.exports = ProductVariantController;
