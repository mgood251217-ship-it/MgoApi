const pool = require('../config/db');
const Payment = require('../models/Payment');
const Project = require('../models/Project');
const Finance = require('../models/Finance');
const { refreshFinance } = require('./FinanceRefreshController');
const asyncHandler = require('../middleware/asyncHandler');
const BusinessError = require('../utils/BusinessError');
const {
    moneyCents,
    moneyDecimal,
    paymentInputCents,
    formatMoneyNumber,
} = require('../utils/money');
const { dateTime } = require('../utils/orderValues');
const {
    updateStoreCache,
    updateOrderTrigger,
    sendMgoNotificationHeaders,
} = require('../utils/cacheHelpers');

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

function reply(req, res, success, message, data = [], status = 200) {
    try {
        sendMgoNotificationHeaders(res, req.user.store_id);
    } catch (error) {
        console.error('Payment headers:', error.code || error.name);
    }
    return res.status(status).json({
        success,
        message,
        data,
    });
}

const endpoint = (handler) =>
    asyncHandler(async (req, res) => {
        try {
            return await handler(req, res);
        } catch (error) {
            if (!error.business) console.error('Payment:', error.code || error.name);
            return reply(
                req,
                res,
                false,
                error.business ? error.message : 'Pembayaran gagal disimpan.',
                [],
                error.business ? error.status || 200 : 500
            );
        }
    });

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

function orderId(value) {
    return ['string', 'number'].includes(typeof value) &&
        /^[1-9][0-9]*$/.test(String(value)) &&
        Number.isSafeInteger(Number(value))
        ? Number(value)
        : 0;
}

const create = endpoint(async (req, res) => {
    const body = req.body || {},
        id = orderId(body.order_id);
    if (!id) throw new BusinessError('Order tidak ditemukan');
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
        const order = await getOrder(db, id, store, true),
            payments = Payment.forConnection(db),
            project = Project.forConnection(db);
        totalCents = moneyCents(order.total);
        paidCents = moneyCents(await payments.getPaidByOrderId(id));
        if (totalCents === null || paidCents === null)
            throw new BusinessError('Nilai tagihan atau pembayaran tidak valid.');
        const settle = body.lunas_method != null;
        const nominal = settle ? totalCents - paidCents : paymentInputCents(body.nominal ?? 0);
        if (nominal === null || nominal <= 0n || nominal > 999999999999999n)
            throw new BusinessError(settle ? 'Sudah Lunas' : 'Nominal Invalid');
        const method = settle ? body.lunas_method : (body.payment_method ?? '');
        if (typeof method !== 'string' || !['CASH', 'TF'].includes(method.toUpperCase()))
            throw new BusinessError('Metode pembayaran tidak valid.');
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
        if (!(await payments.createPayment(data)))
            throw new BusinessError('Pembayaran gagal disimpan.');
        await refreshFinance(Finance.forConnection(db), store, data.date.slice(0, 10));
        const previous = await project.getLastProjectProcessByOrderId(id);
        const process =
            truthy(previous) && previous !== 'BELUM BAYAR' ? previous : 'BELUM DIPROSES';
        await project.updateProject({
            ...data,
            process,
            user_id: null,
        });
        const status = await project.getLastProjectStatusByOrderId(id);
        description = titleCase(truthy(previous) ? previous : truthy(status) ? status : '-');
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
        message = 'Pembayaran berhasil, tetapi cache belum diperbarui. Muat ulang data order.';
    }
    return reply(req, res, true, message, {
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
    });
});
const orderPayment = endpoint(async (req, res) => {
    const id = orderId(req.query.order_id),
        store = Number(req.user.store_id);
    const connection = await pool.getConnection();
    try {
        // Baca total, daftar, dan jumlah dari snapshot yang sama ketika ada pembayaran bersamaan.
        await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await connection.beginTransaction();
        const db = database(connection),
            order = await getOrder(db, id, store),
            model = Payment.forConnection(db);
        const payments = await model.getPaymentByOrderId(id),
            paid = await model.getPaidByOrderId(id);
        const totalCents = moneyCents(order.total),
            paidCents = moneyCents(paid);
        await connection.commit();
        return reply(req, res, true, 'Success', {
            payments,
            paid,
            is_lunas:
                totalCents !== null &&
                totalCents > 0n &&
                paidCents !== null &&
                paidCents >= totalCents,
        });
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
});
module.exports = {
    create,
    orderPayment,
};
