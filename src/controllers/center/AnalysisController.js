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
            const p = Input.period(req.query),
                rows = await new Model(db).analysis(req.administrator.access, p);
            return {
                startDate: p.start,
                endDate: p.end,
                storesData: rows.map((r) => ({
                    name: r.name,
                    branch: r.branch,
                    ...Object.fromEntries(
                        [
                            'jumlahPesanan',
                            'belumBayar',
                            'dp',
                            'lunas',
                            'totalNominal',
                            'pendapatan',
                        ].map((k) => [k, Number(r[k])])
                    ),
                })),
            };
        }, true)
    )
);
const receivables = asyncHandler(async (req, res) =>
    success(
        res,
        await transaction(async (db) => {
            const store = Input.id(req.query.store_id || 0, 'Toko tidak valid.', 0);
            if (store) await new Stores(db).authorize(store, req.administrator.administrator_id);
            const data = await new Model(db).receivables(req.administrator.access, store);
            return { data, total: data.reduce((n, r) => n + Number(r.hutang), 0) };
        }, true)
    )
);
module.exports = { index, receivables };
