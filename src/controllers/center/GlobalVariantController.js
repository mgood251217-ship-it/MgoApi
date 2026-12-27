const crypto = require('node:crypto');
const Input = require('../../requests/center/GlobalCatalogRequest');
const { options } = require('./VariantController');
const BusinessError = require('../../utils/BusinessError');

const GlobalVariantController = {
    formOptions(names, values, skipBlank = false) {
        if (
            !Array.isArray(names) ||
            !Array.isArray(values) ||
            names.length !== values.length ||
            names.length > 8
        )
            throw new BusinessError('Isi maksimal 8 pasangan pilihan varian.');
        const rows = names
            .map((name, i) => [Input.fold(name), Input.fold(values[i])])
            .filter(([name, value]) => !skipBlank || name || value);
        return options(
            rows.map((r) => r[0]),
            rows.map((r) => r[1])
        );
    },
    async add(model, global, input, db, schema) {
        const selected = formOptions(
                input.variant_option_names ?? [],
                input.variant_option_values ?? [],
                true
            ),
            key = Input.variantKey(selected);
        if (
            (await model.variants(global, false)).some(
                (v) => Input.variantKey(v.options_json) === key
            )
        )
            throw new BusinessError('Kombinasi varian global sudah ada.');
        return model.saveGlobalVariant(
            0,
            global,
            {
                options_json: Input.json(selected),
                combination_key: hash(key),
            },
            schema
        );
    },
    async edit(model, global, input, db, schema) {
        const id = Input.id(input.edit_variant_id),
            variants = await model.variants(global, true),
            old = variants.find((v) => Number(v.id) === id),
            scope = input.variant_save_scope ?? 'global';
        if (!old || !['global', 'linked'].includes(scope))
            throw new BusinessError('Pilih varian global dan penerapan yang valid.');
        const selected = formOptions(
                input.variant_option_names ?? [],
                input.variant_option_values ?? []
            ),
            key = Input.variantKey(selected),
            normalized = Input.parseOptions(key),
            previous = Input.parseOptions(old.options_json);
        if (JSON.stringify(Object.keys(previous)) !== JSON.stringify(Object.keys(normalized)))
            throw new BusinessError(
                'Jenis pilihan varian tetap. Ubah nilai pilihan yang tersedia.'
            );
        if (variants.some((v) => Number(v.id) !== id && Input.variantKey(v.options_json) === key))
            throw new BusinessError('Kombinasi varian global sudah ada.');
        const linked = scope === 'linked' ? await model.saleVariants(global, [id], true) : [],
            prepared = [];
        for (const row of linked) {
            const local = Input.parseOptions(row.options_json),
                names = Object.keys(local).map(Input.fold).sort();
            if (JSON.stringify(names) !== JSON.stringify(Object.keys(normalized)))
                throw new BusinessError(
                    'Jenis pilihan varian cabang berbeda. Perubahan dibatalkan.'
                );
            const siblings = await model.localVariants(row.store_id, row.product_id, true);
            if (
                siblings.some(
                    (v) =>
                        Number(v.id) !== Number(row.id) &&
                        (Input.variantKey(v.options_json) === key ||
                            Number(v.global_variant_id) === id)
                )
            )
                throw new BusinessError('Varian ganda di cabang. Perubahan dibatalkan.');
            prepared.push({
                row,
                options: Object.fromEntries(
                    Object.keys(local).map((name) => [name, normalized[Input.fold(name)]])
                ),
            });
        }
        await model.saveGlobalVariant(
            id,
            global,
            {
                options_json: Input.json(selected),
                combination_key: hash(key),
            },
            schema
        );
        for (const { row, options } of prepared)
            await model.saveOptions(row.store_id, row.product_id, row.id, options, row.price);
        return {
            updated: linked.length,
            stores:
                scope === 'linked'
                    ? [...new Set(linked.map((v) => Number(v.store_id)))]
                    : [
                          ...new Set(
                              (await model.linked(global, false)).map((p) => Number(p.store_id))
                          ),
                      ],
        };
    },
    prices(input, variants) {
        const result = {};
        for (const [key, value] of Object.entries(Input.map(input))) {
            const id = Input.id(key);
            if (!variants.some((v) => Number(v.id) === id))
                throw new BusinessError('Varian tidak sesuai dengan master produk.');
            result[id] = Input.price(value, true);
        }
        return result;
    },
    async salePrices(model, global, input, db, schema) {
        const ids = Input.ids(input.sale_variant_ids),
            values = Input.map(input.variant_sale_prices),
            variants = await model.variants(global, false),
            prepared = new Map();
        if (!ids.length) throw new BusinessError('Pilih varian dan isi harga jual baru.');
        for (const id of ids) {
            if (!variants.some((v) => Number(v.id) === id))
                throw new BusinessError('Varian tidak sesuai dengan master produk.');
            prepared.set(id, Input.decimal(values[id], 2, 9999999999999.99, true));
        }
        const linked = await model.saleVariants(global, ids, true);
        for (const id of ids)
            if (!linked.some((v) => Number(v.global_variant_id) === id))
                throw new BusinessError('Varian belum memiliki cabang yang terhubung.');
        for (const row of linked)
            await model.update(
                'product_variants',
                row.id,
                {
                    price: prepared.get(Number(row.global_variant_id)),
                },
                schema
            );
        return {
            updated: linked.length,
            stores: [...new Set(linked.map((v) => Number(v.store_id)))],
        };
    },
    hash(key) {
        return crypto.createHash('sha256').update(key).digest('hex');
    },
};

module.exports = GlobalVariantController;
