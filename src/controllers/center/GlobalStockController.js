const { read, write, Input } = require('./StockContext');
const Model = require('../../models/center/GlobalStock');
const Stores = require('../../models/center/Store');
const Access = require('../../models/center/AdministratorAccess');
const { requiredFor } = require('../../utils/centerPermissions');
const Report = require('../GlobalStockReportController');
const Csv = require('../../requests/center/StockCsvRequest');
const N = require('../../utils/globalStockNumbers');
const transaction = require('../../utils/centerTransaction');
const asyncHandler = require('../../middleware/asyncHandler');
const BusinessError = require('../../utils/BusinessError');
const actions = [
    'add_global_stock',
    'edit_global_stock',
    'delete_global_stock',
    'add_global_stock_category',
    'edit_global_stock_category',
    'delete_global_stock_category',
    'import_global_stock',
    'export_global_stock',
    'migrate_global_stock',
];
const index = read(async ({ req, db, stores, store }) => {
    const model = new Model(db),
        month = Input.month(req.query),
        tab = req.query.tab ?? 'stok',
        search = Input.text(req.query.search),
        category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
    if (!['stok', 'pengiriman'].includes(tab) || Buffer.byteLength(search) > 200)
        throw new BusinessError('Filter laporan tidak valid.');
    const categories = store ? await model.core.getCategories(store) : [],
        names = new Map(categories.map((c) => [Number(c.id), c.name]));
    if (category && !names.has(category))
        throw new BusinessError('Kategori tidak tersedia di toko ini.');
    const rules = await new Access(db).permissions(req.administrator.administrator_id),
        permissions = Object.fromEntries(
            actions.map((a) => [
                a,
                req.administrator.access === 'ALL' ||
                    requiredFor(a).every((k) => !Object.hasOwn(rules, k) || rules[k] === 1),
            ])
        );
    const report =
        store && tab === 'stok'
            ? await new Report(model.core).getData(store, month, categories)
            : null;
    let rows = report
        ? report.stock_rows.filter(
              (r) =>
                  (!category || Number(r.global_stock_category_id) === category) &&
                  (!search ||
                      [r.name, r.variant, r.unit_type]
                          .join(' ')
                          .toUpperCase()
                          .includes(search.toUpperCase()))
          )
        : store
          ? await model.core.getDeliveries(store, month + '%')
          : [];
    if (tab === 'pengiriman' && search)
        rows = rows.filter((r) =>
            [r.item_name, r.item_variant, r.item_unit_type, r.from_store, r.to_store]
                .join(' ')
                .toUpperCase()
                .includes(search.toUpperCase())
        );
    const groups = {};
    if (tab === 'stok')
        for (const row of rows) {
            const id = Number(row.global_stock_category_id);
            if (!groups[id]) groups[id] = { name: names.get(id), rows: [] };
            groups[id].rows.push(row);
        }
    const masterLinksReady = !!store && tab === 'stok' && (await model.ready()),
        canManageMasters = req.administrator.access === 'ALL';
    return {
        masterOptions: canManageMasters && masterLinksReady ? await model.masters() : [],
        masterLinksReady,
        masterLinks: masterLinksReady
            ? Object.fromEntries((await model.links(store)).map((r) => [r.stock_id, r]))
            : {},
        canManageMasters,
        migrationReady:
            permissions.migrate_global_stock &&
            (await model.schema.has('global_stock_monthly_values', 'opening_adjustment')),
        migrationStocks:
            permissions.migrate_global_stock && report
                ? report.stock_rows.map((r) => ({
                      id: Number(r.id),
                      category_id: Number(r.global_stock_category_id),
                      name: r.name,
                      variant: r.variant,
                      unit_type: r.unit_type,
                      category: r.category_name,
                      stock: N.number(N.read(r.current_stock)),
                  }))
                : [],
        permissions,
        stores,
        store,
        storeName: stores.find((s) => Number(s.store_id) === store)?.name ?? '',
        month,
        days: new Date(
            Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)
        ).getUTCDate(),
        today: Input.today(),
        tab,
        category,
        categories,
        search,
        total: rows.length,
        rows,
        groups,
    };
});
function catalog(isCategory, command) {
    return write(async ({ req, model, store, input }) => {
        const table = isCategory ? 'global_stock_categories' : 'global_stocks',
            id = command === 'add' ? 0 : Input.id(req.params.id),
            old = id ? await model.find(table, id, store) : null;
        if (command === 'delete') {
            const ids = isCategory
                ? (await model.stocks(store))
                      .filter((r) => Number(r.global_stock_category_id) === id)
                      .map((r) => Number(r.id))
                : [id];
            if (isCategory) await model.deleteCategoryHistory(store, ids);
            else await model.ensureDeletable(store, ids);
            if (isCategory)
                for (const stock of ids) await model.delete('global_stocks', stock, store);
            await model.delete(table, id, store);
            return { id };
        }
        const data = { name: Input.field(input.name) };
        if (!isCategory) {
            await model.requireCatalog();
            const metadata = Input.metadata(input),
                category = Input.id(input.category_id);
            if (old && !metadata.explicit_unit) metadata.unit_type = old.unit_type;
            if (old?.global_stock_master_id && metadata.unit_type !== old.unit_type)
                throw new BusinessError(
                    'Lepaskan hubungan master terlebih dahulu untuk mengganti satuan.'
                );
            await model.find('global_stock_categories', category, store);
            Object.assign(data, {
                variant: metadata.variant,
                unit_type: metadata.unit_type,
                price: Input.decimal(input.price ?? 0),
                global_stock_category_id: category,
            });
        }
        return {
            id: await model.save(
                table,
                id,
                command === 'add' ? { ...data, store_id: store } : data,
                command === 'add' ? null : store
            ),
        };
    });
}
const importCsv = write(async ({ req, model, store }) => {
    await model.requireCatalog();
    const rows = Csv.read(req.file),
        counts = { imported: 0, updated: 0, unchanged: 0 },
        categories = new Map();
    for (const row of rows) {
        if (!categories.has(row.category)) {
            const matches = (await model.core.getCategories(store))
                .filter((c) => c.name.toUpperCase() === row.category.toUpperCase())
                .sort((a, b) => Number(a.id) - Number(b.id));
            categories.set(
                row.category,
                matches[0]?.id ||
                    (await model.save('global_stock_categories', 0, {
                        store_id: store,
                        name: row.category,
                    }))
            );
        }
        const category = categories.get(row.category),
            old = await model.imported(
                store,
                category,
                row.name,
                row.variant,
                row.explicit_unit ? row.unit_type : null
            );
        if (!old) {
            await model.save('global_stocks', 0, {
                store_id: store,
                global_stock_category_id: category,
                name: row.name,
                variant: row.variant,
                unit_type: row.unit_type,
                price: row.price,
            });
            counts.imported++;
        } else if (Number(row.price) > 0 && Number(row.price) !== Number(old.price)) {
            await model.save('global_stocks', old.id, { price: row.price }, store);
            counts.updated++;
        } else counts.unchanged++;
    }
    return counts;
});
const exportCsv = asyncHandler(async (req, res) => {
    const store = Input.id(req.centerStore),
        rows = await transaction(async (db) => {
            await new Stores(db).authorize(store, req.administrator.administrator_id);
            return new Model(db).core.getStocks(store);
        }, true),
        csv = Csv.encode([
            ['Nama Kategori', 'Nama Barang', 'Varian', 'Satuan', 'Harga Dasar'],
            ...rows.map((r) => [r.category_name, r.name, r.variant, r.unit_type, r.price]),
        ]);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set(
        'Content-Disposition',
        'attachment; filename="Master_Barang_' + store + '_' + Input.today() + '.csv"'
    );
    return res.send(csv);
});
module.exports = {
    index,
    create: catalog(false, 'add'),
    update: catalog(false, 'edit'),
    delete: catalog(false, 'delete'),
    createCategory: catalog(true, 'add'),
    updateCategory: catalog(true, 'edit'),
    deleteCategory: catalog(true, 'delete'),
    importCsv,
    exportCsv,
};
