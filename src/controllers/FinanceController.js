const FinanceRequest = require('../requests/FinanceRequest');
const pool = require('../config/db');
const Finance = require('../models/Finance');
const { refreshFinance: refreshDailyFinance } = require('./FinanceRefreshController');

const BusinessError = require('../utils/BusinessError');
const { dateTime, integer } = require('../utils/orderValues');
const files = require('../utils/financeFiles');
const env = require('../config/env');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const { success: sendSuccess, error: sendError } = require('../utils/response');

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
        model: Finance,
        store: Number(req.user.store_id),
    };
}

function reply(req, res, success, message, data = [], status = 200) {
    try {
        sendMgoNotificationHeaders(res, req.user.store_id);
    } catch (error) {
        console.error('Finance headers:', error.code || error.name);
    }
    return success
        ? sendSuccess(res, data, message, status)
        : sendError(res, message, status, data);
}

const endpoint = (handler) => async (req, res) => {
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
};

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

const FinanceController = {
    async finance(req, res, next) {
        return endpoint(async (req, res) => {
            const { start, end } = FinanceRequest.interval(req.query);
            const connection = await pool.getConnection();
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
                            Number(row.omset_offline) +
                            Number(row.omset_online) -
                            Number(row.transfer),
                    })
                );
                const expenditure = (
                    await ctx.model.getExpenditureByIntervalDate(ctx.store, start, end)
                ).map((row) => ({
                    ...row,
                    img_link:
                        row.img && row.img !== '0'
                            ? files.datedFolder(env.uploadUrl + '/image/bukti/', name, row.date) +
                              row.img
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
        })(req, res, next);
    },
    async expenditureCategories(req, res, next) {
        return endpoint(async (req, res) =>
            reply(req, res, true, 'Sukses Mengambil data', await Finance.getExpenditureCategories())
        )(req, res, next);
    },
    async createIncome(req, res, next) {
        return endpoint(async (req, res) => {
            const body = req.body || {};
            const { amount, date, info } = FinanceRequest.input(body);
            await transaction(req, async (ctx) => {
                await ctx.model.createIncome({
                    store_id: ctx.store,
                    information: info,
                    nominal: amount,
                    date,
                });
                await refreshDailyFinance(ctx.model, ctx.store, date, ctx.db);
            });
            return reply(
                req,
                res,
                true,
                notify(req.user.store_id, ['finance', 'payments'], 'Berhasil Menambahkan Pemasukan')
            );
        })(req, res, next);
    },
    async createExpenditure(req, res, next) {
        return endpoint(async (req, res) => {
            const body = req.body || {};
            const { amount, date, info } = FinanceRequest.input(body);
            let pending;
            try {
                await transaction(req, async (ctx) => {
                    const name = await storeName(req, ctx);
                    let img = '';
                    if (req.file) {
                        const saved = await files.upload(req.file, 'bukti', name, date);
                        img = saved.file;
                        pending = {
                            kind: 'bukti',
                            name,
                            date,
                            file: img,
                        };
                    }
                    await ctx.model.createExpenditure({
                        store_id: ctx.store,
                        information: info,
                        nominal: amount,
                        img,
                        date,
                        expenditure_category_id: integer(body.expenditure_category_id),
                    });
                    await refreshDailyFinance(ctx.model, ctx.store, date, ctx.db);
                });
            } catch (error) {
                await discard(pending);
                throw error;
            }
            return reply(
                req,
                res,
                true,
                notify(
                    req.user.store_id,
                    ['finance', 'payments'],
                    'Berhasil Menambahkan Pengeluaran'
                )
            );
        })(req, res, next);
    },
    async createTf(req, res, next) {
        return endpoint(async (req, res) => {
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

                    saved = await files.upload(req.file, 'buktitf', name, date);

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
            return reply(
                req,
                res,
                true,
                notify(req.user.store_id, ['payments'], 'Pembayaran berhasil')
            );
        })(req, res, next);
    },
    async deleteTf(req, res, next) {
        return endpoint(async (req, res) => {
            const id = integer(req.body.transfer_id);
            const result = await transaction(req, async (ctx) => {
                const row = await ctx.model.getTfById(id, ctx.store);
                if (!row) {
                    const error = new BusinessError(
                        'Bukti transfer tidak ditemukan pada toko ini.'
                    );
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
            return reply(req, res, true, notify(req.user.store_id, ['payments'], message));
        })(req, res, next);
    },
    async syncFinanceInterval(req, res, next) {
        return endpoint(async (req, res) => {
            const { start, end } = FinanceRequest.interval({
                start_date: req.body.start_date,
                end_date: req.body.end_date,
            });
            const dates = getDatesFromRange(start, end);
            await transaction(req, async (ctx) => {
                for (const date of dates)
                    await refreshDailyFinance(ctx.model, ctx.store, date, ctx.db);
            });
            return reply(
                req,
                res,
                true,
                notify(req.user.store_id, ['finance', 'payments'], 'Sinkron Berhasil')
            );
        })(req, res, next);
    },
    async refreshFinance(store, date, connection = pool) {
        try {
            return await refreshDailyFinance(Finance, store, date, database(connection));
        } catch (error) {
            console.error('Finance refresh:', error);
            return {
                success: false,
                message: 'Terjadi kesalahan sistem. Silakan coba lagi.',
            };
        }
    },
};

module.exports = FinanceController;
