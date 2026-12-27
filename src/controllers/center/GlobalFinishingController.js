const GlobalCatalogContext = require('./GlobalCatalogContext');
const Input = require('../../requests/center/GlobalCatalogRequest');
const Service = require('./GlobalCatalogService');
const BusinessError = require('../../utils/BusinessError');
const key = (row) =>
    [Input.fold(row.name), Input.unit(row.unit_type), Input.fold(row.category)].join('|');

async function match(model, store, globals, db) {
    const counts = { added: 0, kept: 0, missing: 0, ambiguous: 0 },
        byId = new Set(globals.map((g) => Number(g.id))),
        groups = new Map();
    for (const global of globals) {
        const k = key(global);
        groups.set(k, [...(groups.get(k) || []), global]);
    }
    for (const local of await model.locals(store, true)) {
        if (Number(local.global_finishing_id)) {
            counts[byId.has(Number(local.global_finishing_id)) ? 'kept' : 'missing']++;
            continue;
        }
        const matches = groups.get(key(local)) || [];
        if (matches.length !== 1) {
            counts[matches.length ? 'ambiguous' : 'missing']++;
            continue;
        }
        await model.linkLocal(store, local.finishing_id, matches[0].id);
        counts.added++;
    }
    return counts;
}

const GlobalFinishingController = {
    async index(req, res, next) {
        return GlobalCatalogContext.endpoint('finishings', false, async ({ req, db, model, schema }) => {
            const ready = await model.ready(schema),
                tab = req.query.tab ?? 'prices';
            if (!['prices', 'links'].includes(tab)) throw new BusinessError('Halaman tidak valid.');
            const globals = ready ? await model.all(false) : [],
                stores = ready ? await model.stores(false) : [],
                byId = new Map(globals.map((g) => [Number(g.id), g]));
            let globalId = Input.id(req.query.global_id ?? 0, 'Finishing tidak valid.', 0),
                store = Input.id(
                    req.query.store_id ??
                        (stores.some((s) => Number(s.store_id) === 25)
                            ? 25
                            : (stores[0]?.store_id ?? 0)),
                    'Toko tidak valid.',
                    0
                );
            const finishing = Input.id(req.query.finishing_id ?? 0, 'Finishing tidak valid.', 0);
            if (ready && globalId && !byId.has(globalId))
                throw new BusinessError('Master Finishing tidak ditemukan.');
            if (ready && store && !stores.some((s) => Number(s.store_id) === store))
                throw new BusinessError('Toko tidak ditemukan.');
            const locals = ready && store ? await model.locals(store, false) : [];
            for (const row of locals) {
                row.global_name = byId.get(Number(row.global_finishing_id))?.name ?? null;
                row.global_status =
                    row.global_name !== null
                        ? 'linked'
                        : Number(row.global_finishing_id)
                          ? 'missing'
                          : 'unlinked';
            }
            const local = locals.find((r) => Number(r.finishing_id) === finishing) || null;
            if (finishing && !local)
                throw new BusinessError('Finishing lokal tidak tersedia pada toko ini.');
            if (
                !Object.hasOwn(req.query, 'global_id') &&
                local &&
                byId.has(Number(local.global_finishing_id))
            )
                globalId = Number(local.global_finishing_id);
            let selected = byId.get(globalId) || null;
            const categories = [...new Set(globals.map((g) => g.category))];
            let category = Input.text(
                req.query.global_category ?? selected?.category ?? categories[0] ?? ''
            );
            if (!categories.includes(category)) category = categories[0] ?? '';
            if (selected && selected.category !== category) {
                globalId = 0;
                selected = null;
            }
            const options = globals.filter((g) => g.category === category),
                linked = selected
                    ? (await model.linked(globalId, false)).map((r) => ({
                          finishing_id: r.finishing_id,
                          store_id: r.store_id,
                      }))
                    : [];
            return {
                ready,
                tab,
                globals,
                stores,
                globalId,
                store,
                finishing,
                locals,
                local,
                selected,
                categories,
                category,
                options,
                linked,
                tracking: await schema.has('finishings', 'track_stock'),
                linkedCount: locals.filter((r) => r.global_status === 'linked').length,
                localCount: locals.length,
                catalogSummary:
                    tab === 'prices'
                        ? Object.fromEntries(
                              (await model.summary(options.map((o) => o.id))).map((r) => [r.id, r])
                          )
                        : {},
            };
        })(req, res, next);
    },
    async save(req, res, next) {
        return GlobalCatalogContext.endpoint('finishings', true, async ({ db, model, schema, stores, input }) => {
            let id = Input.id(input.global_id ?? 0, 'Master tidak valid.', 0);
            const globals = await model.all(true),
                old = globals.find((g) => Number(g.id) === id),
                command = Input.text(input.command);
            if (id && !old) throw new BusinessError('Master Finishing tidak ditemukan.');
            let cache = [],
                modules = ['finishings', 'failures'],
                result = {};
            if (command === 'prices') {
                if (!old) throw new BusinessError('Pilih master finishing.');
                await model.saveMaster(
                    id,
                    {
                        maklun_price: Input.price(input.maklun_price ?? old.maklun_price),
                        failed_price: Input.price(input.failed_price ?? old.failed_price),
                    },
                    schema
                );
                cache = await Service.linkedStores(model, id, db);
            } else if (command === 'save') {
                const { scope, fields, ...data } = Input.master(input, old, true);
                id = await model.saveMaster(id, data, schema);
                if (scope === 'linked') {
                    result.updated = await Service.propagate(
                        model,
                        id,
                        fields,
                        data,
                        input,
                        db,
                        schema
                    );
                    modules.push('products', 'orders');
                    if (fields.includes('category')) modules.push('categories');
                }
                cache = await Service.linkedStores(model, id, db);
            } else if (['link', 'match'].includes(command)) {
                const store = Input.id(input.store_id);
                if (!stores.some((s) => Number(s.store_id) === store))
                    throw new BusinessError('Toko tidak ditemukan.');
                if (command === 'match') {
                    cache =
                        String(input.all_stores) === '1'
                            ? stores.map((s) => Number(s.store_id))
                            : [store];
                    const counts = { added: 0, kept: 0, missing: 0, ambiguous: 0 };
                    for (const target of cache)
                        for (const [key, value] of Object.entries(
                            await match(model, target, globals, db)
                        ))
                            counts[key] += value;
                    result.counts = counts;
                } else {
                    const finishing = Input.id(input.finishing_id),
                        local = await model.find('finishings', store, finishing, true);
                    if (old && Input.unit(local.unit_type) !== Input.unit(old.unit_type))
                        throw new BusinessError('Satuan finishing lokal dan global berbeda.');
                    await model.linkLocal(store, finishing, id || null);
                    cache = [store];
                }
            } else throw new BusinessError('Aksi tidak valid.');
            return { global_id: id, ...result, _stores: cache, _modules: modules };
        })(req, res, next);
    },
};

module.exports = GlobalFinishingController;
