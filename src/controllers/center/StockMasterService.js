const crypto = require('node:crypto');
const Core = require('../../models/center/GlobalStock').core;
const Input = require('../../requests/center/StockRequest');
const { fold: foldValue, json } = require('../../requests/center/GlobalCatalogRequest');
const BusinessError = require('../../utils/BusinessError');

const StockMasterService = {
    hash(value) {
        return crypto.createHash('sha256').update(value).digest('hex');
    },

    fold(value) {
        return foldValue(value);
    },

    identity(category, name, variant, unit) {
        return this.hash(
            json([
                Number(category),
                this.fold(name),
                this.fold(variant === '-' ? '' : variant),
                this.fold(unit),
            ])
        );
    },

    match(a, b) {
        return (
            this.fold(a.category_name) === this.fold(b.category_name) &&
            this.fold(a.name) === this.fold(b.name) &&
            this.fold(a.variant) === this.fold(b.variant) &&
            this.fold(a.unit_type) === this.fold(b.unit_type)
        );
    },

    async category(model, store, name, schema = null) {
        const old = (await Core.getCategories(store)).find(
            (category) => this.fold(category.name) === this.fold(name)
        );
        return (
            old?.id ||
            model.save('global_stock_categories', 0, { store_id: store, name }, null, schema)
        );
    },

    async create(model, store, master, schema = null) {
        const category = await this.category(model, store, master.category_name, schema),
            id = await model.save(
                'global_stocks',
                0,
                {
                    store_id: store,
                    global_stock_category_id: category,
                    name: master.name,
                    variant: master.variant,
                    unit_type: master.unit_type,
                    price: master.price,
                },
                null,
                schema
            );
        await model.link(store, id, master.id);
        return id;
    },

    async autoLink(model) {
        const categories = new Map(
                (await model.masterCategories()).map((category) => [
                    category.name_key,
                    Number(category.id),
                ])
            ),
            masters = new Map(
                (await model.masters()).map((master) => [master.identity_key, Number(master.id)])
            ),
            occupied = new Set(),
            candidates = new Map(),
            stores = new Set();
        let linked = 0,
            ambiguous = 0;
        for (const row of await model.locals(0)) {
            const store = Number(row.store_id);
            if (row.global_stock_master_id) {
                occupied.add(store + ':' + row.global_stock_master_id);
                continue;
            }
            const category = categories.get(this.hash(this.fold(row.category_name))),
                master = this.identity(category || 0, row.name, row.variant, row.unit_type);
            const masterId = masters.get(master);
            if (category && masterId) {
                const key = store + ':' + masterId;
                candidates.set(key, [...(candidates.get(key) || []), row]);
            }
        }
        for (const [key, rows] of candidates) {
            if (rows.length !== 1 || occupied.has(key)) {
                ambiguous += rows.length;
                continue;
            }
            const [store, master] = key.split(':').map(Number);
            await model.link(store, rows[0].id, master);
            stores.add(store);
            linked++;
        }
        return { linked, ambiguous, stores: [...stores] };
    },

    async apply(model, id, data, categoryName, fields, stores, schema = null) {
        const changed = new Set(),
            rows = await model.linked(id),
            values = Object.fromEntries(
                Object.entries(data).filter(
                    ([key]) =>
                        fields.includes(key) &&
                        ['name', 'variant', 'unit_type', 'price'].includes(key)
                )
            ),
            ids = new Set(stores.map((store) => Number(store.store_id)));
        for (const row of rows) {
            const store = Number(row.store_id);
            if (!ids.has(store))
                throw new BusinessError('Barang terhubung pada toko yang tidak tersedia.');
            const changes = { ...values };
            if (fields.includes('category'))
                changes.global_stock_category_id = await this.category(
                    model,
                    store,
                    categoryName,
                    schema
                );
            if (Object.keys(changes).length)
                await model.save('global_stocks', row.id, changes, store, schema);
            changed.add(store);
        }
        return { updated: rows.length, stores: [...changed] };
    },

    async provide(model, input, stores) {
        const masterId = Input.id(input.master_id),
            all = await model.masters(),
            selected = all.find((row) => Number(row.id) === masterId),
            scope = input.provide_scope ?? 'variant',
            targetIds = input.target_store_ids == null ? null : Input.ids(input.target_store_ids),
            available = new Map(stores.map((row) => [Number(row.store_id), row]));
        if (targetIds !== null && !targetIds.length)
            throw new BusinessError('Pilih minimal satu cabang tujuan.');
        if (targetIds !== null && targetIds.some((id) => !available.has(id)))
            throw new BusinessError('Cabang tujuan tidak tersedia.');
        if (!selected || !['variant', 'product', 'category'].includes(scope))
            throw new BusinessError('Pilih master stok opname dan jenis penambahan yang valid.');
        const masters =
                scope === 'variant'
                    ? [selected]
                    : scope === 'category'
                      ? all.filter(
                            (master) => Number(master.category_id) === Number(selected.category_id)
                        )
                      : all.filter(
                            (master) =>
                                Number(master.category_id) === Number(selected.category_id) &&
                                this.fold(master.name) === this.fold(selected.name)
                        ),
            inventory = await model.locals(0),
            changed = new Set(),
            issues = [],
            counts = { created: 0, connected: 0, existing: 0, skipped: 0 };
        const targets = targetIds === null ? stores : targetIds.map((id) => available.get(id));
        for (const storeRow of targets) {
            const store = Number(storeRow.store_id);
            for (const master of masters) {
                const locals = inventory.filter((row) => Number(row.store_id) === store);
                if (
                    locals.some((row) => Number(row.global_stock_master_id) === Number(master.id))
                ) {
                    counts.existing++;
                    continue;
                }
                const matches = locals.filter((row) => this.match(row, master));
                if (
                    matches.length > 1 ||
                    (matches.length && Number(matches[0].global_stock_master_id))
                ) {
                    counts.skipped++;
                    if (issues.length < 5) issues.push(storeRow.name + ' / ' + master.name);
                    continue;
                }
                if (matches.length) {
                    await model.link(store, matches[0].id, master.id);
                    matches[0].global_stock_master_id = master.id;
                    counts.connected++;
                } else {
                    const id = await this.create(model, store, master);
                    inventory.push({
                        ...master,
                        id,
                        store_id: store,
                        global_stock_master_id: master.id,
                    });
                    counts.created++;
                }
                changed.add(store);
            }
        }
        return { counts, issues, stores: [...changed] };
    },

    group(rows, categoryKey) {
        const groups = {};
        for (const row of rows) {
            const id = Number(row[categoryKey]);
            if (!groups[id]) groups[id] = { name: row.category_name, rows: [] };
            groups[id].rows.push(row);
        }
        for (const group of Object.values(groups)) {
            const products = new Map();
            for (const row of group.rows) {
                const name = this.fold(row.name);
                if (!products.has(name)) products.set(name, { name: row.name, rows: [] });
                products.get(name).rows.push(row);
            }
            group.products = [...products.values()].sort((a, b) =>
                a.name.localeCompare(b.name, undefined, {
                    numeric: true,
                    sensitivity: 'base',
                })
            );
            for (const product of group.products)
                product.rows.sort(
                    (a, b) =>
                        a.variant.localeCompare(b.variant, undefined, {
                            numeric: true,
                            sensitivity: 'base',
                        }) ||
                        a.unit_type.localeCompare(b.unit_type) ||
                        Number(a.id) - Number(b.id)
                );
        }
        return groups;
    },
};

module.exports = StockMasterService;
