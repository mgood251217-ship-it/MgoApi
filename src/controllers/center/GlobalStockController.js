const { read, write, Input } = require('./StockContext');
const GlobalStock = require('../../models/center/GlobalStock');
const AdministratorAccess = require('../../models/center/AdministratorAccess');
const { requiredFor } = require('../../utils/centerPermissions');
const Report = require('../GlobalStockReportController');
const N = require('../../utils/globalStockNumbers');
const BusinessError = require('../../utils/BusinessError');
const actions = [
    'add_global_stock',
    'edit_global_stock',
    'delete_global_stock',
    'add_global_stock_category',
    'edit_global_stock_category',
    'delete_global_stock_category',
    'migrate_global_stock',
];
const index = read(async ({ req, db, stores, store }) => {
    const month = Input.month(req.query),
        tab = req.query.tab ?? 'stok',
        search = Input.text(req.query.search),
        category = Input.id(req.query.category_id || 0, 'Kategori tidak valid.', 0);
    if (!['stok', 'pengiriman'].includes(tab) || Buffer.byteLength(search) > 200)
        throw new BusinessError('Filter laporan tidak valid.');
    const categories = store ? await GlobalStock.core.getCategories(store, db) : [],
        names = new Map(categories.map((c) => [Number(c.id), c.name]));
    if (category && !names.has(category))
        throw new BusinessError('Kategori tidak tersedia di toko ini.');
    const rules = await AdministratorAccess.permissions(req.administrator.administrator_id, db),
        permissions = Object.fromEntries(
            actions.map((a) => [
                a,
                req.administrator.access === 'ALL' ||
                    requiredFor(a).every((k) => !Object.hasOwn(rules, k) || rules[k] === 1),
            ])
        );
    const report =
        store && tab === 'stok'
            ? await new Report(GlobalStock.core, db).getData(store, month, categories)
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
          ? await GlobalStock.core.getDeliveries(store, month + '%', db)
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
    const masterLinksReady =
            !!store && tab === 'stok' && (await GlobalStock.ready(GlobalStock.schemaFor(db), db)),
        canManageMasters = req.administrator.access === 'ALL';
    return {
        masterOptions: canManageMasters && masterLinksReady ? await GlobalStock.masters(db) : [],
        masterLinksReady,
        masterLinks: masterLinksReady
            ? Object.fromEntries((await GlobalStock.links(store, db)).map((r) => [r.stock_id, r]))
            : {},
        canManageMasters,
        migrationReady:
            permissions.migrate_global_stock &&
            (await GlobalStock.schemaFor(db).has(
                'global_stock_monthly_values',
                'opening_adjustment'
            )),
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
    return write(async ({ req, db, model, schema, store, input }) => {
        const table = isCategory ? 'global_stock_categories' : 'global_stocks',
            id = command === 'add' ? 0 : Input.id(req.params.id),
            old = id ? await model.find(table, id, store, true, db) : null;
        if (command === 'delete') {
            const ids = isCategory
                ? (await model.stocks(store, null, db))
                      .filter((r) => Number(r.global_stock_category_id) === id)
                      .map((r) => Number(r.id))
                : [id];
            if (isCategory) await model.deleteCategoryHistory(store, ids, db);
            else await model.ensureDeletable(store, ids, db);
            if (isCategory)
                for (const stock of ids) await model.delete('global_stocks', stock, store, db);
            await model.delete(table, id, store, db);
            return { id };
        }
        const data = { name: Input.field(input.name) };
        if (!isCategory) {
            await model.requireCatalog(schema, db);
            const metadata = Input.metadata(input),
                category = Input.id(input.category_id);
            if (old && !metadata.explicit_unit) metadata.unit_type = old.unit_type;
            if (old?.global_stock_master_id && metadata.unit_type !== old.unit_type)
                throw new BusinessError(
                    'Lepaskan hubungan master terlebih dahulu untuk mengganti satuan.'
                );
            await model.find('global_stock_categories', category, store, true, db);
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
                command === 'add' ? null : store,
                schema,
                db
            ),
        };
    });
}
module.exports = {
    index,
    create: catalog(false, 'add'),
    update: catalog(false, 'edit'),
    delete: catalog(false, 'delete'),
    createCategory: catalog(true, 'add'),
    updateCategory: catalog(true, 'edit'),
    deleteCategory: catalog(true, 'delete'),
};
