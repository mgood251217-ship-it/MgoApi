const pool = require('../config/db');
const Finance = require('../models/Finance');
const { refreshFinance: refreshDailyFinance } = require('./FinanceRefreshController');
const asyncHandler = require('../middleware/asyncHandler');
const BusinessError = require('../utils/BusinessError');
const { dateTime, integer } = require('../utils/orderValues');
const { moneyInputDecimal } = require('../utils/money');
const files = require('../utils/financeFiles');
const env = require('../config/env');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');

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

function context(connection, req) {
    const db = database(connection);
    return {
        db,
        model: Finance.forConnection(db),
        store: Number(req.user.store_id),
    };
}

function reply(req, res, success, message, data = [], status = 200) {
    try {
        sendMgoNotificationHeaders(res, req.user.store_id);
    } catch (error) {
        console.error('Finance headers:', error.code || error.name);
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
            if (!error.business) console.error('Finance:', error.code || error.name);
            return reply(
                req,
                res,
                false,
                error.business ? error.message : 'Gagal menyimpan ke database',
                [],
                error.business ? error.status || 200 : 500
            );
        }
    });

async function transaction(req, work) {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        const ctx = context(connection, req);
        const [[branch]] = await ctx.db.query(
            'SELECT store_id FROM stores WHERE store_id=? FOR UPDATE',
            [ctx.store]
        );
        if (!branch) throw new BusinessError('Toko tidak tersedia.');
        const result = await work(ctx);
        await connection.commit();
        return result;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

function notify(store, modules, message) {
    try {
        for (const name of modules) updateStoreCache(store, name);
        return message;
    } catch (error) {
        console.error('Finance cache:', error.code || error.name);
        return message + '. Data sudah tersimpan, tetapi cache belum diperbarui. Muat ulang data.';
    }
}

async function storeName(req, ctx) {
    if (req.user.store_name != null) return String(req.user.store_name);
    const [[row]] = await ctx.db.query('SELECT name FROM stores WHERE store_id=?', [ctx.store]);
    return row?.name ?? 'Toko';
}

function dateOnly(value) {
    if (typeof value !== 'string') throw new BusinessError('Tanggal tidak valid.');
    const date = value.trim();
    const parsed = new Date(date + 'T00:00:00Z');
    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date
    )
        throw new BusinessError('Tanggal tidak valid.');
    return date;
}

function getDatesFromRange(start, end) {
    const dates = [],
        current = new Date(start + 'T00:00:00Z'),
        last = new Date(end + 'T00:00:00Z');
    while (current <= last) {
        dates.push(current.toISOString().slice(0, 10));
        current.setUTCDate(current.getUTCDate() + 1);
    }
    return dates;
}

function nominal(body) {
    const amount = moneyInputDecimal(body.nominal ?? 0);
    if (amount === null)
        throw new BusinessError('Nominal harus berupa angka dengan maksimal 2 angka desimal.');
    return amount;
}

function information(body) {
    if (body.information != null && typeof body.information !== 'string')
        throw new BusinessError('Keterangan tidak valid.');
    return String(body.information ?? '')
        .trim()
        .replace(/[a-z]/g, (letter) => letter.toUpperCase());
}

async function ownedOrder(ctx, id) {
    const [[row]] = await ctx.db.query(
        'SELECT order_id FROM orders WHERE order_id=? AND store_id=?',
        [id, ctx.store]
    );
    if (!row) {
        const error = new BusinessError('Order tidak ditemukan pada toko ini.');
        error.status = 404;
        throw error;
    }
}

async function discard(upload) {
    if (!upload) return;
    try {
        await files.remove(upload.kind, upload.name, upload.date, upload.file);
    } catch (error) {
        console.error('Finance upload cleanup:', error.code || error.name);
    }
}

const finance = endpoint(async (req, res) => {
    const today = dateTime().slice(0, 10),
        start = dateOnly(req.query.start_date ?? today),
        end = dateOnly(req.query.end_date ?? today),
        connection = await pool.getConnection();
    try {
        await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await connection.beginTransaction();
        const ctx = context(connection, req),
            name = await storeName(req, ctx);
        const rows = (await ctx.model.getFinanceByIntervalDate(ctx.store, start, end)).map(
            (row) => ({
                ...row,
                total_omset: Number(row.omset_offline) + Number(row.omset_online),
                cash_masuk:
                    Number(row.omset_offline) + Number(row.omset_online) - Number(row.transfer),
            })
        );
        const expenditure = (
            await ctx.model.getExpenditureByIntervalDate(ctx.store, start, end)
        ).map((row) => ({
            ...row,
            img_link:
                row.img && row.img !== '0'
                    ? files.datedFolder(env.uploadUrl + '/image/bukti/', name, row.date) + row.img
                    : '',
        }));
        const income = await ctx.model.getIncomeByIntervalDate(ctx.store, start, end);
        await connection.commit();
        return reply(req, res, true, 'Success', {
            finance: rows,
            expenditure,
            income,
        });
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
});
const expenditureCategories = endpoint(async (req, res) =>
    reply(
        req,
        res,
        true,
        'Sukses Mengambil data',
        await Finance.forConnection(database(pool)).getExpenditureCategories()
    )
);
const createIncome = endpoint(async (req, res) => {
    const body = req.body || {},
        amount = nominal(body),
        date = dateOnly(body.date),
        info = information(body);
    await transaction(req, async (ctx) => {
        await ctx.model.createIncome({
            store_id: ctx.store,
            information: info,
            nominal: amount,
            date,
        });
        await refreshDailyFinance(ctx.model, ctx.store, date);
    });
    return reply(
        req,
        res,
        true,
        notify(req.user.store_id, ['finance', 'payments'], 'Berhasil Menambahkan Pemasukan')
    );
});
const createExpenditure = endpoint(async (req, res) => {
    const body = req.body || {},
        amount = nominal(body),
        date = dateOnly(body.date),
        info = information(body);
    let pending;
    try {
        await transaction(req, async (ctx) => {
            const name = await storeName(req, ctx);
            let img = '';
            if (req.file) {
                try {
                    const saved = await files.upload(req.file, 'bukti', name, date);
                    img = saved.file;
                    pending = {
                        kind: 'bukti',
                        name,
                        date,
                        file: img,
                    };
                } catch (error) {
                    if (error.business) throw error;
                    throw new BusinessError(error.message);
                }
            }
            await ctx.model.createExpenditure({
                store_id: ctx.store,
                information: info,
                nominal: amount,
                img,
                date,
                expenditure_category_id: integer(body.expenditure_category_id),
            });
            await refreshDailyFinance(ctx.model, ctx.store, date);
        });
    } catch (error) {
        await discard(pending);
        throw error;
    }
    return reply(
        req,
        res,
        true,
        notify(req.user.store_id, ['finance', 'payments'], 'Berhasil Menambahkan Pengeluaran')
    );
});
const createTf = endpoint(async (req, res) => {
    if (!req.file) {
        res.end();
        return;
    }
    const order = integer(req.body.order_id),
        date = dateTime();
    let pending;
    try {
        await transaction(req, async (ctx) => {
            await ownedOrder(ctx, order);
            const name = await storeName(req, ctx);
            let saved;
            try {
                saved = await files.upload(req.file, 'buktitf', name, date);
            } catch (error) {
                if (error.business) throw error;
                throw new BusinessError(error.message);
            }
            pending = {
                kind: 'buktitf',
                name,
                date,
                file: saved.file,
            };
            await ctx.model.createTf({
                order_id: order,
                store_id: ctx.store,
                pictureName: saved.file,
                date,
            });
        });
    } catch (error) {
        await discard(pending);
        throw error;
    }
    return reply(req, res, true, notify(req.user.store_id, ['payments'], 'Pembayaran berhasil'));
});
const deleteTf = endpoint(async (req, res) => {
    const id = integer(req.body.transfer_id);
    const result = await transaction(req, async (ctx) => {
        const row = await ctx.model.getTfById(id, ctx.store);
        if (!row) {
            const error = new BusinessError('Bukti transfer tidak ditemukan pada toko ini.');
            error.status = 404;
            throw error;
        }
        if (row.img && !files.validFile(row.img))
            throw new BusinessError('Nama berkas bukti tidak valid.');
        const name = await storeName(req, ctx);
        await ctx.model.deleteTf(id, ctx.store);
        return {
            row,
            name,
        };
    });
    let message = 'Berhasil menghapus transfer';
    if (result.row.img) {
        try {
            await files.remove('buktitf', result.name, result.row.date, result.row.img);
        } catch (error) {
            console.error('Finance proof cleanup:', error.code || error.name);
            message = 'Data transfer dihapus, tetapi berkas bukti belum dapat dihapus.';
        }
    }
    // Payload diagnostik lama tetap tersedia untuk kompatibilitas klien.
    const dynamic =
        files.datedFolder(env.uploadPath + '/image/buktitf/', result.name, result.row.date) +
        (result.row.img || '');
    const fallback =
        env.uploadPath.replace(/\/+$/, '') +
        '/image/buktitf/' +
        files.storeFolder(result.name) +
        '/' +
        (result.row.img || '');
    return reply(
        req,
        res,
        true,
        notify(req.user.store_id, ['payments'], message),
        dynamic + '&&&' + fallback
    );
});
const syncFinanceInterval = endpoint(async (req, res) => {
    const dates = getDatesFromRange(dateOnly(req.body.start_date), dateOnly(req.body.end_date));
    await transaction(req, async (ctx) => {
        for (const date of dates) await refreshDailyFinance(ctx.model, ctx.store, date);
    });
    return reply(
        req,
        res,
        true,
        notify(req.user.store_id, ['finance', 'payments'], 'Sinkron Berhasil')
    );
});

async function refreshFinance(store, date, connection = pool) {
    try {
        return await refreshDailyFinance(Finance.forConnection(connection), store, date);
    } catch (error) {
        return {
            success: false,
            message: 'Terjadi kesalahan sistem: ' + error.message,
        };
    }
}

module.exports = {
    finance,
    expenditureCategories,
    createIncome,
    createExpenditure,
    createTf,
    deleteTf,
    syncFinanceInterval,
    refreshFinance,
};
