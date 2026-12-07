const Model = require('../../models/center/GlobalStock');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/StockRequest');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
const { read } = require('./CatalogContext');
function write(handler, all = false) {
    return asyncHandler(async (req, res) => {
        if (all && req.administrator.access !== 'ALL') {
            const e = new BusinessError('Halaman ini hanya untuk akun dengan akses ALL.');
            e.status = 403;
            throw e;
        }
        const store = all ? 0 : Input.id(req.centerStore);
        const result = await transaction(async (db) => {
            const model = new Model(db),
                stores = all ? await model.lockStores() : null;
            if (!all)
                await new Stores(db).authorize(store, req.administrator.administrator_id, true);
            return handler({
                req,
                db,
                model,
                schema: model.schema,
                stores,
                store,
                input: req.body ?? {},
            });
        });
        const { _stores = [store], ...data } = result ?? {};
        return success(res, { ...data, cache_updated: await publish(_stores, ['global_stocks']) });
    });
}
module.exports = { read, write, Input };
