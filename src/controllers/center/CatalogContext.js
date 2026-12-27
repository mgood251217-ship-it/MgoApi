const Stores = require('../../models/center/Store');
const Model = require('../../models/center/CatalogSettings');
const Input = require('../../requests/center/CatalogRequest');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
function read(handler) {
    return asyncHandler(async (req, res) =>
        success(
            res,
            await transaction(async (db) => {
                const stores = await new Stores(db).visible(req.administrator.access);
                const store = req.query.store_id
                    ? Input.id(req.query.store_id)
                    : Number(stores[0]?.store_id || 0);
                if (store)
                    await new Stores(db).authorize(store, req.administrator.administrator_id);
                const model = Model,
                    schema = Model.schemaFor(db);
                return handler({ req, db, model, schema, stores, store });
            }, true)
        )
    );
}
// Dropdown hanya mengambil data cabang pada URL; tidak memuat seluruh halaman/list toko.
function lookup(handler) {
    return asyncHandler(async (req, res) =>
        success(
            res,
            await transaction(async (db) => {
                const store = Input.id(req.centerStore);
                await new Stores(db).authorize(store, req.administrator.administrator_id);
                const model = Model,
                    schema = Model.schemaFor(db);
                return handler({ req, db, model, schema, store });
            }, true)
        )
    );
}
function write(modules, handler) {
    return asyncHandler(async (req, res) => {
        const store = req.centerStore;
        const data = await transaction(async (db) => {
            await new Stores(db).authorize(store, req.administrator.administrator_id, true);
            const model = Model,
                schema = Model.schemaFor(db);
            return (await handler({ req, db, model, schema, store, input: req.body })) || {};
        });
        const { _orders = [], ...result } = data;
        let updated = await publish([store], modules);
        for (const order of _orders) updated = (await publish([store], [], order)) && updated;
        return success(res, { ...result, cache_updated: updated });
    });
}
module.exports = { read, lookup, write, Input };
