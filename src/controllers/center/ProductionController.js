const Model = require('../../models/center/OperationsReport');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/OperationsRequest');
const transaction = require('../../utils/centerTransaction');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
const index = asyncHandler(async (req, res) =>
    success(
        res,
        await transaction(async (db) => {
            const period = Input.period(req.query),
                stores = await new Stores(db).visible(req.administrator.access),
                store =
                    req.query.store_id != null && req.query.store_id !== ''
                        ? Input.id(req.query.store_id)
                        : null;
            if (store) await new Stores(db).authorize(store, req.administrator.administrator_id);
            const rows = await new Model(db).production(
                    store ? [store] : stores.map((s) => Number(s.store_id)),
                    period
                ),
                merged = new Map();
            for (const row of rows) {
                const key =
                        row.nama_barang.trim().toLowerCase() +
                        '_' +
                        row.satuan.trim().toLowerCase(),
                    old = merged.get(key);
                if (old) {
                    old.total_terjual += Number(row.total_terjual);
                    old.total_omset += Number(row.total_omset);
                } else
                    merged.set(key, {
                        ...row,
                        total_terjual: Number(row.total_terjual),
                        total_omset: Number(row.total_omset),
                    });
            }
            return {
                stores,
                current_store_id: store,
                start_date: period.start,
                end_date: period.end,
                productions: [...merged.values()].sort((a, b) => b.total_omset - a.total_omset),
            };
        }, true)
    )
);
module.exports = { index };
