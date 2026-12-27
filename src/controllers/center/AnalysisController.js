const Model = require('../../models/center/OperationsReport');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/OperationsRequest');
const transaction = require('../../utils/centerTransaction');

const { success } = require('../../utils/response');

const AnalysisController = {
    async index(req, res) {
        return success(
            res,
            await transaction(async (db) => {
                const p = Input.period(req.query),
                    rows = await Model.analysis(req.administrator.access, p);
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
        );
    },
    async receivables(req, res) {
        return success(
            res,
            await transaction(async (db) => {
                const store = Input.id(req.query.store_id || 0, 'Toko tidak valid.', 0);
                if (store) await Stores.authorize(store, req.administrator.administrator_id);
                const data = await Model.receivables(req.administrator.access, store);
                return { data, total: data.reduce((n, r) => n + Number(r.hutang), 0) };
            }, true)
        );
    },
};

module.exports = AnalysisController;
