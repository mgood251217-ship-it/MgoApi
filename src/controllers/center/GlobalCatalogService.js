const Input = require('../../requests/center/GlobalCatalogRequest');
const { dateTime } = require('../../utils/orderValues');
const BusinessError = require('../../utils/BusinessError');

const GlobalCatalogService = {
    async category(model, store, name, db, schema) {
        if (!name) return null;
        const matches = (await model.catalogByCategory('categories', store, 0)).filter(
            (category) => Input.fold(category.name) === name
        );
        if (matches.length > 1)
            throw new BusinessError('Kategori duplikat di toko #' + store + '.');
        return (
            matches[0]?.category_id ||
            model.insert(
                'categories',
                {
                    store_id: store,
                    name,
                    created_at: dateTime(),
                    updated_at: dateTime(),
                },
                schema
            )
        );
    },

    async propagate(model, global, fields, values, input, db, schema) {
        const rows = await model.linked(global, true),
            changes = {},
            categories = new Map();
        for (const field of ['name', 'unit_type', 'track_stock'])
            if (fields.includes(field)) changes[field] = values[field];
        if (
            fields.includes('track_stock') &&
            (!(await schema.has(model.kind, 'track_stock')) || values.track_stock == null)
        )
            throw new BusinessError('Pengaturan kelola stok belum tersedia.');
        if (fields.includes('price')) changes.price = Input.price(input.linked_price);
        for (const row of rows) {
            const data = { ...changes },
                store = Number(row.store_id);
            if (fields.includes('category')) {
                if (!categories.has(store))
                    categories.set(
                        store,
                        await GlobalCatalogService.category(
                            model,
                            store,
                            values.category,
                            db,
                            schema
                        )
                    );
                data.category_id = categories.get(store);
            }
            await model.update(model.kind, row[model.localKey], data, schema);
        }
        return rows.length;
    },

    async linkedStores(model, id, db) {
        return [...new Set((await model.linked(id, false)).map((row) => Number(row.store_id)))];
    },
};

module.exports = GlobalCatalogService;
