const GlobalStock = require('../../models/center/GlobalStock');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/StockRequest');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
const CatalogContext = require('./CatalogContext');

const StockContext = {
    Input,

    read(handler) {
        return CatalogContext.read(handler);
    },

    write(handler, all = false) {
        return async (req, res) => {
            if (all && req.administrator.access !== 'ALL') {
                const error = new BusinessError('Halaman ini hanya untuk akun dengan akses ALL.');
                error.status = 403;
                throw error;
            }
            const store = all ? 0 : Input.id(req.centerStore);
            const result = await transaction(async (db) => {
                const stores = all ? await GlobalStock.lockStores() : null;
                if (!all) await Stores.authorize(store, req.administrator.administrator_id, true);
                return handler({
                    req,
                    db,
                    model: GlobalStock,
                    schema: GlobalStock.schemaFor(),
                    stores,
                    store,
                    input: req.body ?? {},
                });
            });
            const { _stores = [store], ...data } = result ?? {};
            return success(res, {
                ...data,
                cache_updated: await publish(_stores, ['global_stocks']),
            });
        };
    },
};

module.exports = StockContext;
