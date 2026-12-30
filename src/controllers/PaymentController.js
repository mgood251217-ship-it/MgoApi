const PaymentRequest = require('../requests/PaymentRequest');
const pool = require('../config/db');
const Payment = require('../models/Payment');
const Project = require('../models/Project');
const Finance = require('../models/Finance');
const { refreshFinance } = require('./FinanceRefreshController');

const BusinessError = require('../utils/BusinessError');
const { moneyCents, moneyDecimal, formatMoneyNumber } = require('../utils/money');
const { dateTime } = require('../utils/orderValues');
const {
    updateStoreCache,
    updateOrderTrigger,
    sendMgoNotificationHeaders,
} = require('../utils/cacheHelpers');
const { success, error } = require('../utils/response');

const database = (connection) => ({
    query: (sql, values) =>
        connection.query(
            {
                sql,
                dateStrings: true,
            },
            values
        ),
});

const truthy = (value) => !!value && value !== '0';

const titleCase = (value) =>
    String(value)
        .replace(/[A-Z]/g, (letter) => letter.toLowerCase())
        .replace(/(^|[ \t\r\n\f\v])([a-z])/g, (_, space, letter) => space + letter.toUpperCase());

const endpoint = (handler) => async (req, res) => {
    try {
        try {
            sendMgoNotificationHeaders(res, req.user.store_id);
        } catch (failure) {
            console.error('Payment headers:', failure.code || failure.name);
        }
        return await handler(req, res);
    } catch (failure) {
        if (!failure.business) console.error('Payment:', failure.code || failure.name);
        return error(
            res,
            failure.business ? failure.message : 'Pembayaran gagal disimpan.',
            failure.business ? failure.status || 200 : 500,
            []
        );
    }
};

async function getOrder(db, id, store, lock = false) {
    const [[order]] = await db.query(
        'SELECT order_id,total FROM orders WHERE order_id=? AND store_id=?' +
            (lock ? ' FOR UPDATE' : ''),
        [id, store]
    );
    if (!order) {
        const error = new BusinessError('Order tidak ditemukan');
        error.status = 404;
        throw error;
    }
    return order;
}

const PaymentController = {
    async create(req, res, next) {
        return endpoint(async (req, res) => {
            const body = req.body || {},
                id = PaymentRequest.validateCreate(body);
            const connection = await pool.getConnection();
            let data, totalCents, paidCents, totalPaidCents, complete, description;
            try {
                await connection.beginTransaction();
                const db = database(connection),
                    store = Number(req.user.store_id);
                // Serialisasi pembayaran satu cabang juga melindungi rekap harian dan saldo otomatis.
                const [[branch]] = await db.query(
                    'SELECT store_id FROM stores WHERE store_id=? FOR UPDATE',
                    [store]
                );
                if (!branch) throw new BusinessError('Order tidak ditemukan');
                const order = await getOrder(db, id, store, true);
                totalCents = moneyCents(order.total);
                paidCents = moneyCents(await Payment.getPaidByOrderId(id, db));
                if (totalCents === null || paidCents === null)
                    throw new BusinessError('Nilai tagihan atau pembayaran tidak valid.');
                const settle = body.lunas_method != null;
                const nominal = settle ? totalCents - paidCents : PaymentRequest.nominal(body);
                PaymentRequest.validateNominal(nominal, settle);
                const method = PaymentRequest.method(body, settle);
                totalPaidCents = paidCents + nominal;
                complete = totalPaidCents >= totalCents;
                data = {
                    order_id: id,
                    store_id: store,
                    nominal: moneyDecimal(nominal),
                    payment_method: method,
                    status: complete ? 'LUNAS' : 'DP',
                    date: dateTime(),
                };
                if (!(await Payment.createPayment(data, db)))
                    throw new BusinessError('Pembayaran gagal disimpan.');
                await refreshFinance(Finance, store, data.date.slice(0, 10), db);
                const previous = await Project.getLastProjectProcessByOrderId(id, db);
                const process =
                    truthy(previous) && previous !== 'BELUM BAYAR' ? previous : 'BELUM DIPROSES';
                await Project.updateProject(
                    {
                        ...data,
                        process,
                        user_id: 0,
                    },
                    db
                );
                const status = await Project.getLastProjectStatusByOrderId(id, db);
                description = titleCase(
                    truthy(previous) ? previous : truthy(status) ? status : '-'
                );
                await connection.commit();
            } catch (error) {
                await connection.rollback();
                throw error;
            } finally {
                connection.release();
            }
            const label = complete
                ? titleCase('LUNAS ' + data.payment_method)
                : "<div style='font-size: 12px; line-height: 12px;'>DP: Rp " +
                  formatMoneyNumber(moneyDecimal(totalPaidCents)) +
                  ' | Sisa : Rp ' +
                  formatMoneyNumber(moneyDecimal(totalCents - totalPaidCents)) +
                  '</div>';
            let message = 'Pembayaran berhasil';
            try {
                for (const module of ['orders', 'payments', 'finance'])
                    updateStoreCache(req.user.store_id, module);
                updateOrderTrigger(req.user.store_id, id);
            } catch (error) {
                console.error('Payment cache:', error.code || error.name);
                // Data pembayaran tetap dikembalikan agar klien tidak membayar ulang setelah commit berhasil.
                message =
                    'Pembayaran berhasil, tetapi cache belum diperbarui. Muat ulang data order.';
            }
            return success(
                res,
                {
                    status: data.status,
                    bayar: label,
                    keterangan: description,
                    isLunas: complete,
                    payment: {
                        payment_id: data.payment_id,
                        order_id: id,
                        nominal: data.nominal,
                        payment_method: data.payment_method,
                        status: data.status,
                        date: data.date,
                    },
                },
                message
            );
        })(req, res, next);
    },
    async orderPayment(req, res, next) {
        return endpoint(async (req, res) => {
            const id = PaymentRequest.orderId(req.query.order_id),
                store = Number(req.user.store_id);
            const connection = await pool.getConnection();
            try {
                // Baca total, daftar, dan jumlah dari snapshot yang sama ketika ada pembayaran bersamaan.
                await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
                await connection.beginTransaction();
                const db = database(connection),
                    order = await getOrder(db, id, store);
                const payments = await Payment.getPaymentByOrderId(id, db),
                    paid = await Payment.getPaidByOrderId(id, db);
                const totalCents = moneyCents(order.total),
                    paidCents = moneyCents(paid);
                await connection.commit();
                return success(
                    res,
                    {
                        payments,
                        paid,
                        is_lunas:
                            totalCents !== null &&
                            totalCents > 0n &&
                            paidCents !== null &&
                            paidCents >= totalCents,
                    },
                    'Success'
                );
            } catch (error) {
                await connection.rollback();
                throw error;
            } finally {
                connection.release();
            }
        })(req, res, next);
    },
};

module.exports = PaymentController;
