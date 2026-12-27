const Payment = require('../../models/center/Payment');
const Stores = require('../../models/center/Store');
const Activity = require('../../models/center/Activity');
const Finance = require('../../models/Finance');
const Notification = require('../NotificationController');
const Schema = require('../../models/Schema');
const Input = require('../../requests/center/ManagementRequest');
const Request = require('../../requests/center/PaymentRequest');
const PaymentInput = require('../../requests/PaymentRequest');
const { moneyCents, moneyDecimal } = require('../../utils/money');
const { dateTime } = require('../../utils/orderValues');
const { refreshFinance } = require('../FinanceRefreshController');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const BusinessError = require('../../utils/BusinessError');
const { success } = require('../../utils/response');

async function recalculate(order, store, total, connection) {
    const rows = await Payment.rows(order, store, connection),
        paid = rows.reduce((sum, row) => sum + moneyCents(row.nominal), 0n);
    await Payment.statuses(
        order,
        store,
        paid >= moneyCents(total) ? rows.at(-1)?.payment_id : null,
        connection
    );
}

function change(deleting) {
    return async (req, res) => {
        const store = req.centerStore,
            id = Input.id(req.params.id),
            input = deleting ? null : Request.update(req.body);
        const information = deleting ? Input.text(req.body.keterangan_hapus) : input.information;
        const result = await transaction(async (db) => {
            await Stores.authorize(store, req.administrator.administrator_id, true);
            const before = await Payment.find(id, store);
            if (!before) throw new BusinessError('Pembayaran tidak ditemukan.');
            const order = Input.id(req.body.order_id ?? before.order_id);
            if (order !== Number(before.order_id))
                throw new BusinessError(
                    'Pembayaran tidak sesuai dengan order atau toko yang dipilih. Muat ulang halaman.'
                );
            const row = await Payment.order(order, store);
            if (!row) throw new BusinessError('Order tidak ditemukan.');
            const code = deleting ? 'PAYMENT_DELETE' : 'PAYMENT_UPDATE',
                changes = deleting
                    ? null
                    : Activity.changes(before, {
                          nominal: input.nominal,
                          payment_method: input.payment_method,
                          date: input.date,
                      });
            const data = deleting
                ? {
                      payment_id: id,
                      nominal: before.nominal,
                      payment_method: before.payment_method,
                      date: before.date,
                  }
                : { payment_id: id, changes };
            if (deleting || Object.keys(changes).length)
                await Activity.record(
                    store,
                    code,
                    data,
                    information,
                    order,
                    req.administrator.administrator_id
                );
            if (deleting) await Payment.delete(id);
            else await Payment.update(id, input);
            await recalculate(order, store, row.total, db);
            const notified =
                (deleting || Object.keys(changes).length > 0) &&
                (await Notification.create(db, Schema).centerChanged(
                    code,
                    store,
                    req.administrator.administrator_id,
                    { ...data, information },
                    order
                ));
            for (const date of new Set(
                [
                    String(before.date).slice(0, 10),
                    input?.date.slice(0, 10),
                    dateTime().slice(0, 10),
                ].filter(Boolean)
            ))
                await refreshFinance(Finance, store, date, db);
            return { order, notified };
        });
        const modules = ['activities', 'orders', 'payments', 'finance'];
        if (result.notified) modules.push('notifications');
        return success(
            res,
            { cache_updated: publish([store], modules, result.order) },
            deleting ? 'Pembayaran berhasil dihapus.' : 'Pembayaran berhasil diubah.'
        );
    };
}
const PaymentController = {
    async index(req, res) {
        const input = Input.interval(req.query);
        const data = await transaction(async (db) => {
            const stores = await Stores.visible(req.administrator.access);
            const store =
                req.query.store_id != null && req.query.store_id !== ''
                    ? Input.id(req.query.store_id)
                    : (stores[0]?.store_id ?? null);
            if (store) await Stores.authorize(store, req.administrator.administrator_id);
            const result = store ? await Payment.listing(store, input) : { payments: [], total: 0 };
            return {
                stores,
                current_store_id: store,
                payments: result.payments,
                current_page: input.page,
                total_pages: Math.ceil(result.total / input.limit),
                total_items: result.total,
                search: input.search,
                limit: input.limit,
                start_date: input.start,
                end_date: input.end,
            };
        }, true);
        return success(res, data);
    },
    async create(req, res) {
        const store = req.centerStore,
            order = Input.id(req.body.order_id),
            result = await transaction(async (db) => {
                await Stores.authorize(store, req.administrator.administrator_id, true);
                const row = await Payment.order(order, store);
                if (!row) throw new BusinessError('Order tidak ditemukan');
                const total = moneyCents(row.total),
                    paid = (await Payment.rows(order, store)).reduce(
                        (sum, row) => sum + moneyCents(row.nominal),
                        0n
                    );
                if (total === null)
                    throw new BusinessError('Nilai tagihan atau pembayaran tidak valid.');
                const settle = req.body.lunas_method != null,
                    nominal = settle ? total - paid : PaymentInput.nominal(req.body);
                PaymentInput.validateNominal(nominal, settle);
                const method = PaymentInput.method(req.body, settle);
                const data = {
                    order_id: order,
                    store_id: store,
                    nominal: moneyDecimal(nominal),
                    payment_method: method,
                    status: paid + nominal >= total ? 'LUNAS' : 'DP',
                    date: dateTime(),
                };
                data.payment_id = await Payment.create(data);
                await refreshFinance(Finance, store, data.date.slice(0, 10), db);
                return { payment: data, isLunas: data.status === 'LUNAS' };
            });
        return success(
            res,
            {
                ...result,
                status: result.payment.status,
                cache_updated: publish([store], ['orders', 'payments', 'finance'], order),
            },
            'Pembayaran berhasil'
        );
    },
    async update(req, res, next) {
        return change(false)(req, res, next);
    },
    async delete(req, res, next) {
        return change(true)(req, res, next);
    },
};

module.exports = PaymentController;
