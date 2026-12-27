const StockContext = require('./StockContext');
const Input = StockContext.Input;
const GlobalStock = require('../../models/center/GlobalStock');
const Stores = require('../../models/center/Store');
const Service = require('./StockMasterService');
const BusinessError = require('../../utils/BusinessError');
const denied = () => {
    const e = new BusinessError('Halaman ini hanya untuk akun dengan akses ALL.');
    e.status = 403;
    return e;
};

const GlobalStockMasterController = {
    async index(req, res, next) {
        return StockContext.read(async ({ req, db }) => {
            if (req.administrator.access !== 'ALL') throw denied();
            const ready = await GlobalStock.ready(GlobalStock.schemaFor()),
                categories = ready ? await GlobalStock.masterCategories() : [],
                items = ready ? await GlobalStock.masters() : [],
                linkedStores = ready ? await GlobalStock.linkedStores() : [],
                stores = ready ? await Stores.visible('ALL') : [];
            for (const item of items)
                item.linked_stores = linkedStores
                    .filter((row) => Number(row.master_id) === Number(item.id))
                    .map((row) => ({
                        store_id: Number(row.store_id),
                        name: row.store_name,
                    }));
            const category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0),
                store = Input.id(
                    req.query.store_id ??
                        (stores.some((s) => Number(s.store_id) === 5)
                            ? 5
                            : (stores[0]?.store_id ?? 0)),
                    'Toko tidak valid.',
                    0
                ),
                id = Input.id(req.query.id || 0, 'Master tidak valid.', 0),
                localId = Input.id(req.query.local_id || 0, 'Barang tidak valid.', 0),
                tab = req.query.tab ?? 'master',
                search = Input.text(req.query.search);
            if (!['master', 'links'].includes(tab)) throw new BusinessError('Filter tidak valid.');
            if (category && !categories.some((c) => Number(c.id) === category))
                throw new BusinessError('Kategori global tidak tersedia.');
            if (store && !stores.some((s) => Number(s.store_id) === store))
                throw new BusinessError('Toko tidak tersedia.');
            const selected = items.find((r) => Number(r.id) === id) || null;
            if (id && !selected) throw new BusinessError('Master stok opname tidak tersedia.');
            const options = items.filter((r) => !category || Number(r.category_id) === category),
                localItems =
                    ready && store && tab === 'links' ? await GlobalStock.locals(store) : [],
                local = localItems.find((r) => Number(r.id) === localId) || null;
            if (localId && !local) throw new BusinessError('Barang tidak tersedia pada toko ini.');
            const matches = (row) =>
                    !search ||
                    Service.fold([row.name, row.variant, row.unit_type].join(' ')).includes(
                        Service.fold(search)
                    ),
                rows = options.filter(matches),
                localRows = localItems.filter((row) => {
                    if (!matches(row)) return false;
                    if (!category) return true;
                    const master = items.find(
                        (m) => Number(m.id) === Number(row.global_stock_master_id)
                    );
                    return master
                        ? Number(master.category_id) === category
                        : Service.fold(row.category_name) ===
                              Service.fold(categories.find((c) => Number(c.id) === category).name);
                });
            return {
                groups: Service.group(rows, 'category_id'),
                localGroups: Service.group(localRows, 'global_stock_category_id'),
                ready,
                categories,
                items,
                options,
                stores,
                category,
                store,
                tab,
                search,
                selected,
                local,
                localItems,
            };
        })(req, res, next);
    },
    async save(req, res, next) {
        return StockContext.write(async ({ db, model, schema, stores, input }) => {
            if (!(await model.ready(schema)))
                throw new BusinessError('Skema master stok opname belum tersedia.');
            const command = Input.text(input.command);
            let id = 0,
                result = {},
                changed = [];
            if (command === 'auto_link') {
                const r = await Service.autoLink(model);
                changed = r.stores;
                result = { linked: r.linked, ambiguous: r.ambiguous };
            } else if (command === 'provide_all') {
                const r = await Service.provide(model, input, stores);
                changed = r.stores;
                result = { counts: r.counts, issues: r.issues };
            } else if (command === 'category') {
                id = Input.id(input.id || 0, 'Kategori tidak valid.', 0);
                if (Input.text(input.delete ?? '') === '1') {
                    id = Input.id(input.id);
                    await model.find('global_stock_master_categories', id, null, true);
                    changed = await model.deleteMasterCategory(id);
                } else {
                    const name = Input.field(input.name),
                        key = Service.hash(Service.fold(name)),
                        categories = await model.masterCategories();
                    if (categories.some((c) => c.name_key === key && Number(c.id) !== id))
                        throw new BusinessError('Kategori global sudah ada.');
                    if (id) await model.find('global_stock_master_categories', id, null, true);
                    id = await model.save(
                        'global_stock_master_categories',
                        id,
                        id
                            ? { name, name_key: key }
                            : { name, name_key: key, source_store_id: null },
                        null,
                        schema
                    );
                }
            } else if (command === 'item') {
                id = Input.id(input.id || 0, 'Master tidak valid.', 0);
                const category = Input.id(input.category_id),
                    categories = await model.masterCategories(),
                    cat = categories.find((c) => Number(c.id) === category),
                    old = id ? await model.find('global_stock_masters', id, null, true) : null;
                if (!cat) throw new BusinessError('Kategori global tidak tersedia.');
                const scope = input.save_scope ?? 'global',
                    fields = scope === 'linked' ? (input.linked_fields ?? []) : [];
                if (
                    !['global', 'linked'].includes(scope) ||
                    !Array.isArray(fields) ||
                    fields.some(
                        (f) => !['name', 'variant', 'category', 'unit_type', 'price'].includes(f)
                    ) ||
                    (scope === 'linked' && (!id || !fields.length))
                )
                    throw new BusinessError('Pilih penerapan dan kolom barang yang valid.');
                const name = Input.field(input.name),
                    variant = Input.field(input.variant ?? '', false),
                    unit = Input.field(input.unit_type, true, 32).toUpperCase(),
                    price = Input.decimal(input.price ?? 0),
                    data = {
                        category_id: category,
                        name,
                        variant: variant === '-' ? '' : variant,
                        unit_type: unit,
                        price,
                    };
                if (
                    old &&
                    !fields.includes('unit_type') &&
                    (await model.linked(id)).some((r) => r.unit_type.trim().toUpperCase() !== unit)
                )
                    throw new BusinessError(
                        'Untuk mengganti satuan, pilih penerapan ke cabang dan centang Satuan.'
                    );
                data.identity_key = Service.identity(category, name, data.variant, unit);
                if (
                    (await model.masters()).some(
                        (r) => r.identity_key === data.identity_key && Number(r.id) !== id
                    )
                )
                    throw new BusinessError(
                        'Master stok opname dengan identitas yang sama sudah ada.'
                    );
                id = await model.save('global_stock_masters', id, data, null, schema);
                if (scope === 'linked') {
                    const r = await Service.apply(
                        model,
                        id,
                        data,
                        cat.name,
                        fields,
                        stores,
                        schema
                    );
                    changed = r.stores;
                    result.updated = r.updated;
                }
            } else if (command === 'delete') {
                id = Input.id(input.id);
                await model.find('global_stock_masters', id, null, true);
                if ((await model.linked(id)).length)
                    throw new BusinessError(
                        'Master stok opname masih terhubung dengan barang cabang.'
                    );
                await model.delete('global_stock_masters', id, null);
            } else if (['link', 'provide'].includes(command)) {
                const store = Input.id(input.store_id),
                    master = Input.id(input.master_id || 0, 'Master tidak valid.', 0),
                    all = await model.masters(),
                    selected = all.find((m) => Number(m.id) === master);
                if (!stores.some((s) => Number(s.store_id) === store))
                    throw new BusinessError('Toko tidak tersedia.');
                if (master && !selected)
                    throw new BusinessError('Master stok opname tidak tersedia.');
                const locals = await model.locals(store);
                if (command === 'provide') {
                    if (!selected) throw new BusinessError('Pilih master stok opname.');
                    if (locals.some((r) => Number(r.global_stock_master_id) === master))
                        throw new BusinessError('Master sudah terhubung pada toko ini.');
                    if (locals.some((r) => Service.match(r, selected)))
                        throw new BusinessError(
                            'Barang yang sama sudah ada. Hubungkan barang tersebut terlebih dahulu.'
                        );
                    result.local_id = await Service.create(model, store, selected, schema);
                } else {
                    const local = await model.find(
                        'global_stocks',
                        Input.id(input.local_id),
                        store,
                        true
                    );
                    if (
                        input.expected_master_id != null &&
                        Input.id(input.expected_master_id, 'Hubungan tidak valid.', 0) !==
                            Number(local.global_stock_master_id || 0)
                    )
                        throw new BusinessError(
                            'Hubungan barang sudah berubah. Muat ulang halaman.'
                        );
                    if (
                        selected &&
                        Service.fold(local.unit_type) !== Service.fold(selected.unit_type)
                    )
                        throw new BusinessError('Satuan barang cabang dan global harus sama.');
                    if (
                        master &&
                        locals.some(
                            (r) =>
                                Number(r.global_stock_master_id) === master &&
                                Number(r.id) !== Number(local.id)
                        )
                    )
                        throw new BusinessError(
                            'Barang lain sudah terhubung. Gabungkan melalui Migrasi di Stok Opname.'
                        );
                    await model.link(store, local.id, master);
                    result.local_id = local.id;
                }
                changed = [store];
            } else throw new BusinessError('Tindakan tidak tersedia.');
            return { id, ...result, _stores: changed };
        }, true)(req, res, next);
    },
};

module.exports = GlobalStockMasterController;
