const crypto = require('node:crypto');
const Core = require('../../models/center/GlobalStock').core;
const Input = require('../../requests/center/StockRequest');
const { fold, json } = require('../../requests/center/GlobalCatalogRequest');
const BusinessError = require('../../utils/BusinessError');
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const identity = (category, name, variant, unit) =>
    hash(json([Number(category), fold(name), fold(variant === '-' ? '' : variant), fold(unit)]));
const match = (a, b) =>
    fold(a.category_name) === fold(b.category_name) &&
    fold(a.name) === fold(b.name) &&
    fold(a.variant) === fold(b.variant) &&
    fold(a.unit_type) === fold(b.unit_type);
async function category(model, store, name, connection, schema) {
    const old = (await Core.getCategories(store, connection)).find(
        (c) => fold(c.name) === fold(name)
    );
    return (
        old?.id ||
        model.save(
            'global_stock_categories',
            0,
            { store_id: store, name },
            null,
            schema,
            connection
        )
    );
}
async function create(model, store, master, connection, schema) {
    const cat = await category(model, store, master.category_name, connection, schema),
        id = await model.save(
            'global_stocks',
            0,
            {
                store_id: store,
                global_stock_category_id: cat,
                name: master.name,
                variant: master.variant,
                unit_type: master.unit_type,
                price: master.price,
            },
            null,
            schema,
            connection
        );
    await model.link(store, id, master.id, connection);
    return id;
}
async function autoLink(model, connection, schema) {
    const categories = new Map(
            (await model.masterCategories(connection)).map((c) => [c.name_key, Number(c.id)])
        ),
        masters = new Map(
            (await model.masters(connection)).map((m) => [m.identity_key, Number(m.id)])
        ),
        occupied = new Set(),
        candidates = new Map(),
        stores = new Set();
    let linked = 0,
        ambiguous = 0;
    for (const row of await model.locals(0, connection)) {
        const store = Number(row.store_id);
        if (row.global_stock_master_id) {
            occupied.add(store + ':' + row.global_stock_master_id);
            continue;
        }
        const cat = categories.get(hash(fold(row.category_name))),
            master = masters.get(identity(cat || 0, row.name, row.variant, row.unit_type));
        if (cat && master) {
            const k = store + ':' + master;
            candidates.set(k, [...(candidates.get(k) || []), row]);
        }
    }
    for (const [key, rows] of candidates) {
        if (rows.length !== 1 || occupied.has(key)) {
            ambiguous += rows.length;
            continue;
        }
        const [store, master] = key.split(':').map(Number);
        await model.link(store, rows[0].id, master, connection);
        stores.add(store);
        linked++;
    }
    return { linked, ambiguous, stores: [...stores] };
}
async function apply(model, id, data, categoryName, fields, stores, connection, schema) {
    const changed = new Set(),
        rows = await model.linked(id, connection),
        values = Object.fromEntries(
            Object.entries(data).filter(
                ([key]) =>
                    fields.includes(key) && ['name', 'variant', 'unit_type', 'price'].includes(key)
            )
        ),
        ids = new Set(stores.map((s) => Number(s.store_id)));
    for (const row of rows) {
        const store = Number(row.store_id);
        if (!ids.has(store))
            throw new BusinessError('Barang terhubung pada toko yang tidak tersedia.');
        const changes = { ...values };
        if (fields.includes('category'))
            changes.global_stock_category_id = await category(
                model,
                store,
                categoryName,
                connection,
                schema
            );
        if (Object.keys(changes).length)
            await model.save('global_stocks', row.id, changes, store, schema, connection);
        changed.add(store);
    }
    return { updated: rows.length, stores: [...changed] };
}
async function provide(model, input, stores, connection, schema) {
    const masterId = Input.id(input.master_id),
        all = await model.masters(connection),
        selected = all.find((r) => Number(r.id) === masterId),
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
                  ? all.filter((m) => Number(m.category_id) === Number(selected.category_id))
                  : all.filter(
                        (m) =>
                            Number(m.category_id) === Number(selected.category_id) &&
                            fold(m.name) === fold(selected.name)
                    ),
        inventory = await model.locals(0, connection),
        changed = new Set(),
        issues = [],
        counts = { created: 0, connected: 0, existing: 0, skipped: 0 };
    const targets = targetIds === null ? stores : targetIds.map((id) => available.get(id));
    for (const storeRow of targets) {
        const store = Number(storeRow.store_id);
        for (const master of masters) {
            const locals = inventory.filter((r) => Number(r.store_id) === store);
            if (locals.some((r) => Number(r.global_stock_master_id) === Number(master.id))) {
                counts.existing++;
                continue;
            }
            const matches = locals.filter((r) => match(r, master));
            if (
                matches.length > 1 ||
                (matches.length && Number(matches[0].global_stock_master_id))
            ) {
                counts.skipped++;
                if (issues.length < 5) issues.push(storeRow.name + ' / ' + master.name);
                continue;
            }
            if (matches.length) {
                await model.link(store, matches[0].id, master.id, connection);
                matches[0].global_stock_master_id = master.id;
                counts.connected++;
            } else {
                const id = await create(model, store, master, connection, schema);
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
}
function group(rows, categoryKey) {
    const groups = {};
    for (const row of rows) {
        const id = Number(row[categoryKey]);
        if (!groups[id]) groups[id] = { name: row.category_name, rows: [] };
        groups[id].rows.push(row);
    }
    for (const g of Object.values(groups)) {
        const products = new Map();
        for (const row of g.rows) {
            const name = fold(row.name);
            if (!products.has(name)) products.set(name, { name: row.name, rows: [] });
            products.get(name).rows.push(row);
        }
        g.products = [...products.values()].sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
        );
        for (const p of g.products)
            p.rows.sort(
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
}
module.exports = { identity, hash, fold, match, category, create, autoLink, apply, provide, group };
