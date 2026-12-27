const GlobalStockRequest = require('../requests/GlobalStockRequest');
const pool = require('../config/db');
const Stock = require('../models/GlobalStock');
const Schema = require('../models/Schema');
const Notification = require('./NotificationController');
const Report = require('./GlobalStockReportController');
const N = require('../utils/globalStockNumbers');
const BusinessError = require('../utils/BusinessError');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');

function fail(message, status = 400) {
    const error = new BusinessError(message);
    error.status = status;
    throw error;
}

async function requireStock(ctx, id, store = ctx.store) {
    const stock = GlobalStockRequest.positive(id)
        ? await ctx.model.getGlobalStocksByStoreId(Number(id), store, false)
        : null;
    if (!stock) fail('Barang tidak ditemukan di cabang ini.', 404);
    return stock;
}

const endpoint =
    (work, write = false) =>
    async (req, res) => {
        const connection = await pool.getConnection();
        let active = false;
        const ctx = {
            store: Number(req.user.store_id),
            begin: async () => {
                await connection.beginTransaction();
                active = true;
            },
            failureMessage: write
                ? 'Stok gagal diperbarui. Seluruh perubahan dibatalkan.'
                : 'Data stok belum dapat dimuat. Silakan coba lagi.',
        };
        try {
            const db = {
                query: (sql, values) =>
                    connection.query(
                        typeof sql === 'string'
                            ? {
                                  sql,
                                  dateStrings: true,
                              }
                            : sql,
                        values
                    ),
            };
            ctx.db = db;
            ctx.model = Stock;
            ctx.report = Report.create(ctx.model, db);
            if (!write) {
                await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
                await connection.query('SET TRANSACTION READ ONLY');
                await ctx.begin();
            }
            const result = await work(req, ctx);
            if (active) {
                await connection.commit();
                active = false;
            }
            if (result.cacheStores) {
                let updated = true;
                for (const store of result.cacheStores)
                    try {
                        updateStoreCache(store, 'global_stocks');
                    } catch (error) {
                        updated = false;
                        console.error('Stock cache:', error.code || error.name);
                    }
                if (result.transfer) {
                    result.data = {
                        cache_updated: updated,
                    };
                    if (!updated)
                        result.message =
                            'Barang sudah dikirim, tetapi cache sebagian cabang belum diperbarui. Gunakan Refresh atau Update Cache.';
                } else if (!updated)
                    result.message =
                        'Stok sudah diperbarui, tetapi cache belum diperbarui. Gunakan Update Cache.';
            }
            if (result.notificationStore) {
                try {
                    updateStoreCache(result.notificationStore, 'notifications');
                } catch (error) {
                    console.error('Stock notification cache:', error.code || error.name);
                }
            }
            try {
                sendMgoNotificationHeaders(res, ctx.store);
            } catch (error) {
                console.error('Stock headers:', error.code || error.name);
            }
            return res.json({
                success: true,
                message: result.message ?? 'Success',
                data: result.data ?? [],
            });
        } catch (error) {
            if (active) await connection.rollback();
            if (!error.business) console.error('Stock:', error.code || error.name);
            const business = error.business && (write || error.status !== 409);
            return res.status(business ? error.status || 400 : 500).json({
                success: false,
                message: business ? error.message : ctx.failureMessage,
                data: [],
            });
        } finally {
            connection.release();
        }
    };

async function recalculate(model, id, store, month, connection) {
    const previous = await model.getPreviousMonthlyValue(id, store, month, connection),
        prev = previous ? N.decimal(N.read(previous.final_stock)) : '0.0000';
    if (!(await model.getMonthlyValue(id, store, month, connection)))
        await model.createMonthlyValue(id, store, month, prev, connection);
    let running = previous ? N.read(previous.final_stock) : null;
    for (const row of await model.getMonthlyValuesFrom(id, store, month)) {
        let initial;
        if (running !== null) {
            initial = N.sum(running, N.read(row.opening_adjustment));
            await model.updateMonthlyInitial(row.id, N.decimal(initial), connection);
        } else initial = N.read(row.initial_stock);
        const totals = await model.getMonthlyMovementTotals(
            id,
            store,
            row.month_year + '%',
            connection
        );
        running = N.sum(initial, N.read(totals.sm) - N.read(totals.sk));
        await model.updateMonthlyFinal(row.id, N.decimal(running), connection);
    }
    await model.updateCurrentStock(id, store, connection);
}

const GlobalStockController = {
    async index(req, res, next) {
        return endpoint(async (req, ctx) => {
            const selected = GlobalStockRequest.month(req),
                data = await ctx.report.getData(ctx.store, selected);
            delete data.stock_rows;
            return {
                data: {
                    days_in_month: String(
                        new Date(
                            Date.UTC(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 0)
                        ).getUTCDate()
                    ),
                    available_stores: await ctx.model.getAvailableStores(ctx.store),
                    other_stores_stocks: await ctx.model.getOtherStoresStocks(ctx.store),
                    deliveries: ctx.report.numeric(
                        await ctx.model.getDeliveries(ctx.store, selected + '%'),
                        ['qty']
                    ),
                    ...data,
                },
            };
        })(req, res, next);
    },
    async getAvailableStores(req, res, next) {
        return endpoint(async (req, ctx) => ({
            data: await ctx.model.getAvailableStores(ctx.store),
        }))(req, res, next);
    },
    async getOtherStoresStocks(req, res, next) {
        return endpoint(async (req, ctx) => ({
            data: await ctx.model.getOtherStoresStocks(ctx.store),
        }))(req, res, next);
    },
    async getDeliveries(req, res, next) {
        return endpoint(async (req, ctx) => ({
            data: ctx.report.numeric(
                await ctx.model.getDeliveries(ctx.store, GlobalStockRequest.month(req) + '%'),
                ['qty']
            ),
        }))(req, res, next);
    },
    async getCategories(req, res, next) {
        return endpoint(async (req, ctx) => ({
            data: await ctx.model.getCategories(ctx.store),
        }))(req, res, next);
    },
    async getGroupedStocks(req, res, next) {
        return endpoint(async (req, ctx) => {
            const data = await ctx.report.getData(ctx.store, GlobalStockRequest.month(req));
            delete data.stock_rows;
            return {
                data,
            };
        })(req, res, next);
    },
    async getStockByStoreId(req, res, next) {
        return endpoint(async (req, ctx) => {
            const target = GlobalStockRequest.positive(req.query.store_id);
            if (!target) fail('Cabang tujuan tidak ditemukan.', 404);
            return {
                data: await ctx.model.getStockByStoreId(target),
            };
        })(req, res, next);
    },
    async sendStock(req, res, next) {
        return endpoint(async (req, ctx) => {
            ctx.failureMessage =
                'Pengiriman gagal. Seluruh perubahan dibatalkan. Silakan coba lagi.';
            const body = req.body;
            const { id, destinationInput, automatic, quantity, date } =
                GlobalStockRequest.send(body);
            const source = await requireStock(ctx, id),
                target = GlobalStockRequest.positive(body.to_store_id);
            if (!target || !(await ctx.model.getStore(target)))
                fail('Cabang tujuan tidak ditemukan.', 404);
            if (target === ctx.store) fail('Cabang tujuan harus berbeda dari cabang pengirim.');
            if (!automatic && !Number(source.global_stock_master_id)) {
                if (destinationInput === 'NEW')
                    fail(
                        'Barang dan kategori baru dikelola melalui Center. Pilih barang tujuan yang sudah tersedia.'
                    );
                await requireStock(ctx, destinationInput, target);
            }
            await ctx.begin();
            if ((await ctx.model.lockTransferStores(ctx.store, target)).length !== 2)
                throw Error('Cabang pengiriman berubah.');
            const item = await ctx.model.getGlobalStocksByStoreId(id, ctx.store, true);
            if (!item) throw Error('Barang pengirim sudah tidak tersedia.');
            const master = Number(item.global_stock_master_id || 0);
            if (automatic && !master)
                throw N.conflict(
                    'Barang pengirim belum terhubung ke Master Stok Opname. Hubungkan melalui Center terlebih dahulu.'
                );
            const destinationId = master
                ? await ctx.model.getMasterDestination(target, master)
                : Number(destinationInput);
            if (
                master &&
                !automatic &&
                destinationInput !== null &&
                String(destinationInput) !== String(destinationId)
            )
                throw N.conflict(
                    'Barang tujuan berbeda dengan hubungan Master Stok Opname. Muat ulang data dan pilih barang yang terhubung.'
                );
            const destination = await ctx.model.getGlobalStocksByStoreId(
                destinationId,
                target,
                true
            );
            if (!destination) throw Error('Barang tujuan sudah tidak tersedia.');
            if (item.unit_type !== destination.unit_type)
                throw N.conflict(
                    'Satuan barang asal dan tujuan berbeda (' +
                        item.unit_type +
                        ' dan ' +
                        destination.unit_type +
                        '). Sesuaikan satuannya di Center terlebih dahulu.'
                );
            const qty = N.decimal(quantity);
            await ctx.model.createDelivery(ctx.store, target, id, destinationId, qty, date);
            const sender = await ctx.model.getDailyStock(id, ctx.store, date, 'out');
            if (sender)
                await ctx.model.updateDailyStockOut(
                    sender.id,
                    N.decimal(N.sum(N.read(sender.stock_out), quantity))
                );
            else await ctx.model.createDailyStockOut(id, ctx.store, qty, date);
            const receiver = await ctx.model.getDailyStock(destinationId, target, date, 'in');
            if (receiver)
                await ctx.model.updateDailyStockIn(
                    receiver.id,
                    N.decimal(N.sum(N.read(receiver.stock_in), quantity))
                );
            else await ctx.model.createDailyStockIn(destinationId, target, qty, date);
            await recalculate(ctx.model, id, ctx.store, date.slice(0, 7), ctx.db);
            await recalculate(ctx.model, destinationId, target, date.slice(0, 7), ctx.db);
            const notified = await Notification.create(ctx.db, Schema).stockTransferReceived(
                ctx.store,
                target,
                item,
                qty
            );
            return {
                message: 'Barang berhasil dikirim dan terhubung dengan stok toko tujuan.',
                cacheStores: [ctx.store, target],
                notificationStore: notified ? target : 0,
                transfer: true,
            };
        }, true)(req, res, next);
    },
    async updateDailyStock(req, res, next) {
        return endpoint(async (req, ctx) => {
            const body = req.body,
                input = GlobalStockRequest.daily(body);
            const { date, mode } = input;
            let { incoming, outgoing } = input;
            const id = Number((await requireStock(ctx, body.global_stock_id)).id);
            await ctx.begin();
            if (
                (await ctx.model.lockTransferStores(ctx.store, ctx.store)).length !== 1 ||
                !(await ctx.model.getGlobalStocksByStoreId(id, ctx.store, true))
            )
                throw Error('Barang sudah tidak tersedia.');
            const transfer = await ctx.model.getTransferTotals(id, ctx.store, date),
                transferIn = N.read(transfer.stock_in),
                transferOut = N.read(transfer.stock_out);
            if (mode === 'manual') {
                incoming = N.sum(incoming, transferIn);
                outgoing = N.sum(outgoing, transferOut);
            } else if (incoming < transferIn || outgoing < transferOut)
                throw N.conflict(
                    'Total stok tidak boleh lebih kecil dari jumlah pengiriman antar cabang. Muat ulang data dan ubah stok manual saja.'
                );
            const daily = await ctx.model.getDailyStock(id, ctx.store, date, null);
            if (daily)
                await ctx.model.updateDailyStock(
                    daily.id,
                    N.decimal(incoming),
                    N.decimal(outgoing)
                );
            else
                await ctx.model.createDailyStock(
                    id,
                    ctx.store,
                    N.decimal(incoming),
                    N.decimal(outgoing),
                    date
                );
            await recalculate(ctx.model, id, ctx.store, date.slice(0, 7), ctx.db);
            return {
                message: 'Data stok berhasil diperbarui.',
                cacheStores: [ctx.store],
            };
        }, true)(req, res, next);
    },
};

module.exports = GlobalStockController;
