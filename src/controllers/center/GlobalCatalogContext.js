const Model = require('../../models/center/GlobalCatalog');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
function endpoint(kind, mutating, handler) {
    return asyncHandler(async (req, res) => {
        if (req.administrator.access !== 'ALL') {
            const e = new BusinessError('Halaman ini hanya untuk akun dengan akses ALL.');
            e.status = 403;
            throw e;
        }
        const result = await transaction(async (db) => {
            const model = Model.create(kind),
                schema = Model.schemaFor(db);
            if (mutating && !(await model.ready(db, schema)))
                throw new BusinessError('Skema master global belum tersedia.');
            // Urutan kunci sama dengan mutasi cabang: toko dahulu, baru data katalog.
            const stores = mutating ? await model.stores(db, true) : null;
            return handler({ req, db, model, schema, stores, input: req.body ?? {} });
        }, !mutating);
        if (!mutating) return success(res, result);
        const { _stores = [], _modules = [kind, 'failures'], ...data } = result;
        return success(res, { ...data, cache_updated: await publish(_stores, _modules) });
    });
}
module.exports = { endpoint };
