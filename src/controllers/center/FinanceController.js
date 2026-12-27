const FinanceCenter = require('../../models/center/Finance');
const Stores = require('../../models/center/Store');
const Activity = require('../../models/center/Activity');
const Finance = require('../../models/Finance');
const { refreshFinance } = require('../FinanceRefreshController');
const Input = require('../../requests/center/ManagementRequest');
const Request = require('../../requests/center/FinanceRequest');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');

const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');

function change(kind, deleting) {
    return async (req, res) => {
        const id = Input.id(req.params.id),
            store = req.centerStore,
            expenditure = kind === 'expenditures',
            key = expenditure ? 'expenditure_id' : 'income_id';
        const information = Input.text(req.body[deleting ? 'keterangan_hapus' : 'keterangan']);
        await transaction(async (db) => {
            await Stores.authorize(store, req.administrator.administrator_id, true);
            const before = await FinanceCenter.find(kind, id, store);
            if (!before) throw new BusinessError('Data tidak ditemukan');
            const data = deleting ? null : Request.update(req.body, before, expenditure);
            if (
                expenditure &&
                !deleting &&
                data.expenditure_category_id > 0 &&
                !(await FinanceCenter.category(data.expenditure_category_id))
            )
                throw new BusinessError('Kategori pengeluaran tidak ditemukan.');
            const changes = deleting ? null : Activity.changes(before, data),
                code =
                    (expenditure ? 'EXPENDITURE' : 'INCOME') + (deleting ? '_DELETE' : '_UPDATE');
            if (deleting || Object.keys(changes).length)
                await Activity.record(
                    store,
                    code,
                    deleting
                        ? {
                              [key]: id,
                              information: before.information,
                              nominal: before.nominal,
                          }
                        : { [key]: id, changes },
                    information,
                    0,
                    req.administrator.administrator_id
                );
            if (deleting) await FinanceCenter.delete(kind, id);
            else await FinanceCenter.update(kind, id, data);
            for (const date of new Set(
                [String(before.date).slice(0, 10), data?.date.slice(0, 10)].filter(Boolean)
            ))
                await refreshFinance(Finance, store, date, db);
        });
        return success(
            res,
            { cache_updated: publish([store], ['activities', 'finance']) },
            (expenditure ? 'Pengeluaran' : 'Pemasukan') +
                (deleting ? ' berhasil dihapus' : ' berhasil diubah')
        );
    };
}
const FinanceController = {
    async index(req, res) {
        const input = Input.interval(req.query),
            data = await transaction(async (db) => {
                const stores = await Stores.visible(req.administrator.access),
                    store =
                        req.query.store_id != null && req.query.store_id !== ''
                            ? Input.id(req.query.store_id)
                            : null;
                if (store) await Stores.authorize(store, req.administrator.administrator_id);
                const result = await FinanceCenter.listing(req.administrator.access, store, input);
                const totals = {
                    offline: 0,
                    online: 0,
                    saldo: 0,
                    transfer: 0,
                    expenditure: 0,
                };
                for (const row of result.finances) {
                    row.total_omset = Number(row.omset_offline) + Number(row.omset_online);
                    row.cash = row.total_omset - Number(row.transfer);
                    totals.offline += Number(row.omset_offline);
                    totals.online += Number(row.omset_online);
                    for (const key of ['saldo', 'transfer', 'expenditure'])
                        totals[key] += Number(row[key]);
                }
                totals.omset = totals.offline + totals.online;
                totals.cash = totals.omset - totals.transfer;
                return {
                    ...result,
                    stores,
                    current_store_id: store,
                    startDate: input.start,
                    endDate: input.end,
                    totals,
                };
            }, true);
        return success(res, data);
    },
    async deleteExpenditure(req, res, next) {
        return change('expenditures', true)(req, res, next);
    },
    async updateExpenditure(req, res, next) {
        return change('expenditures', false)(req, res, next);
    },
    async deleteIncome(req, res, next) {
        return change('income', true)(req, res, next);
    },
    async updateIncome(req, res, next) {
        return change('income', false)(req, res, next);
    },
};

module.exports = FinanceController;
