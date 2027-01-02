const ReportRequest = require('../requests/ReportRequest');
const transaction = require('../utils/transaction');
const Report = require('../models/Report');
const Order = require('../models/Order');
const Finance = require('../models/Finance');
const Product = require('../models/Product');
const User = require('../models/User');
const Maklun = require('./MaklunReportController');

const { success } = require('../utils/response');
const { dateTime } = require('../utils/orderValues');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const files = require('../utils/financeFiles');
const env = require('../config/env');
const fs = require('fs/promises');

const todayDate = () => dateTime().slice(0, 10);

function parseOmsetJson(value) {
    if (!value) return null;
    if (typeof value === 'object') return value;
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function omsetVariantLabel(row) {
    const options = parseOmsetJson(row.options_json);
    if (options && typeof options === 'object') {
        const label = Object.values(options).filter(Boolean).join(' / ');
        if (label) return label;
    }
    const snapshot = parseOmsetJson(row.product_variant_data);
    const snapshotOptions = snapshot?.options ?? snapshot?.legacy_options;
    if (snapshotOptions && typeof snapshotOptions === 'object') {
        const label = Object.values(snapshotOptions).filter(Boolean).join(' / ');
        if (label) return label;
    }
    return snapshot?.label ? String(snapshot.label) : '';
}

function aggregateOmsetItems(rows, finishingRows) {
    const grouped = new Map();
    for (const row of rows) {
        const snapshot = parseOmsetJson(row.product_variant_data);
        const variantId = Number(row.product_variant_id || snapshot?.id || 0);
        const key = `${row.product_id}:${variantId}`;
        const label = variantId ? omsetVariantLabel(row) : '';
        const name = String(row.name || '').trim();
        const namaBarang = name + (variantId
            ? ` - ${label || 'Varian #' + variantId}`
            : '');
        const current = grouped.get(key) || {
            nama_barang: namaBarang,
            satuan: row.unit_type,
            total_terjual: 0,
            total_omset: 0,
            decimal_terjual: false,
        };
        const quantity = Number(row.quantity) || 0;
        const size = String(row.size || '').trim();
        let sold = quantity;
        if (String(row.unit_type).toUpperCase() === 'KG') {
            const kg = size.match(/^([\d.]+)\s*kg$/i);
            if (kg) {
                sold = quantity * Number(kg[1]);
                current.decimal_terjual = true;
            }

        } else if (['M', 'M2'].includes(String(row.unit_type).toUpperCase()) && size.includes('x')) {
            const dimensions = size.match(/^([\d.]+)\s*[x×]\s*([\d.]+)(?:\s*(?:m|cm|m2|cm2))?$/i);
            if (dimensions) {
                sold = quantity * Number(dimensions[1]) * Number(dimensions[2]);
                current.decimal_terjual = true;
            }
        }
        current.total_terjual += sold;
        current.total_omset += Number(row.amount) || 0;
        grouped.set(key, current);
    }
    const aggregated = [...grouped.values()].map((row) => ({
        nama_barang: row.nama_barang,
        satuan: row.satuan,
        total_terjual: row.decimal_terjual
            ? row.total_terjual.toFixed(4)
            : String(row.total_terjual),
        total_omset: row.total_omset.toFixed(2),
    }));
    return aggregated.concat(finishingRows).sort(
        (a, b) => Number(b.total_omset) - Number(a.total_omset)
    );
}

function aggregateMaterialUsage(rows) {
    const grouped = new Map();
    for (const row of rows) {
        const snapshot = parseOmsetJson(row.product_variant_data);
        const variantId = Number(row.product_variant_id || snapshot?.id || 0);
        const key = `${row.product_id}:${variantId}`;
        const label = variantId ? omsetVariantLabel(row) : '';
        const name = String(row.name || '').trim();
        const namaBarang = name + (variantId
            ? ` - ${label || 'Varian #' + variantId}`
            : '');
        const current = grouped.get(key) || {
            nama_barang: namaBarang,
            satuan: row.unit_type,
            total_pemakaian: 0,
            category_id: Number(row.category_id) || 0,
        };
        const quantity = Number(row.quantity) || 0;
        const size = String(row.size || '').trim();
        let used = quantity;
        if (String(row.unit_type).toUpperCase() === 'M' && size.includes('x')) {
            const dimensions = size.match(/^([\d.]+)\s*[x×]\s*([\d.]+)(?:\s*(?:m|cm|m2|cm2))?$/i);
            if (dimensions)
                used = quantity * Number(dimensions[1]) * Number(dimensions[2]);
        }
        current.total_pemakaian += used;
        grouped.set(key, current);
    }
    return [...grouped.values()]
        .map((row) => ({
            nama_barang: row.nama_barang,
            satuan: row.satuan,
            total_pemakaian: row.total_pemakaian.toFixed(4),
            category_id: row.category_id,
        }))
        .sort((a, b) => b.category_id - a.category_id || a.nama_barang.localeCompare(b.nama_barang));
}

// Satu snapshot untuk seluruh bagian laporan, termasuk tanggal berbentuk string seperti PHP.
const endpoint = (handler) => async (req, res) => {
    const data = await transaction(
        async (db) => {
            req.report = db;
            req.order = Order;
            req.finance = Finance;
            return handler(req, db);
        },
        { readOnly: true }
    );
    try {
        sendMgoNotificationHeaders(res, req.user.store_id);
    } catch (error) {
        console.error('Report headers:', error.code || error.name);
    }
    return success(res, data);
};

function phpMap(value) {
    return Object.keys(value).length ? value : [];
}

function captureData(rawPayments, dpResult) {
    const dpData = {};
    dpResult.forEach((d) => {
        dpData[d.order_id] = d;
    });
    const dataHarian = [];
    let harianTf = 0;
    let harianCash = 0;
    let harianTotal = 0;
    const dataPelunasan = [];
    let pelunasanTf = 0;
    let pelunasanCash = 0;
    const rekapPerTanggal = {};
    const uniqueOrdersPerDay = {};
    let totalRekapTf = 0;
    let totalRekapCash = 0;
    let totalRekapNominal = 0;
    let totalRekapTransaksi = 0;
    rawPayments.forEach((rowOrig) => {
        const row = {
            ...rowOrig,
        };
        const oid = row.order_id;
        const status = String(row.status).toUpperCase();
        const pCount = dpData[oid] ? dpData[oid].total_frekuensi_bayar : 1;
        const tanggalBayar = String(row.payment_date).slice(0, 10);
        const tanggalOrder = String(row.order_date).slice(0, 10);
        const nominal = Number(row.nominal);
        const method = String(row.payment_method || '')
            .trim()
            .toUpperCase();
        if (!rekapPerTanggal[tanggalBayar]) {
            rekapPerTanggal[tanggalBayar] = {
                tanggal: tanggalBayar,
                total_nominal: 0,
                jumlah_order: 0,
                jumlah_transaksi: 0,
                CASH: 0,
                TF: 0,
            };
        }

        rekapPerTanggal[tanggalBayar].total_nominal += nominal;
        rekapPerTanggal[tanggalBayar].jumlah_transaksi += 1;
        if (!uniqueOrdersPerDay[tanggalBayar]) uniqueOrdersPerDay[tanggalBayar] = {};
        uniqueOrdersPerDay[tanggalBayar][oid] = true;
        if (method === 'TF') {
            rekapPerTanggal[tanggalBayar].TF += nominal;
            totalRekapTf += nominal;
        } else {
            rekapPerTanggal[tanggalBayar].CASH += nominal;
            totalRekapCash += nominal;
        }
        totalRekapNominal += nominal;
        totalRekapTransaksi += 1;
        let statusLabel;
        if (status === 'LUNAS' && pCount > 1) {
            statusLabel = 'PELUNASAN';
        } else if (status === 'DP') {
            statusLabel = 'BAYAR DP';
        } else if (tanggalBayar > tanggalOrder) {
            statusLabel = 'PELUNASAN';
        } else {
            statusLabel = 'LUNAS';
        }
        row.status_label = statusLabel;
        if (method === 'TF') {
            harianTf += nominal;
        } else {
            harianCash += nominal;
        }
        harianTotal += nominal;
        dataHarian.push({
            ...row,
        });
        if (statusLabel === 'PELUNASAN') {
            const dp = dpData[oid] || null;
            const punyaDp = dp && pCount > 1;
            row.dp_nominal = punyaDp ? dp.dp_nominal : 0;
            row.dp_method = punyaDp ? dp.dp_method : '-';
            row.dp_date = punyaDp ? dp.dp_date : '-';
            if (method === 'TF') {
                pelunasanTf += nominal;
            } else {
                pelunasanCash += nominal;
            }
            dataPelunasan.push(row);
        }
    });
    const rekapValues = Object.keys(rekapPerTanggal).map((tgl) => {
        const data = rekapPerTanggal[tgl];
        data.jumlah_order = Object.keys(uniqueOrdersPerDay[tgl]).length;
        return data;
    });
    return {
        harian: {
            data: dataHarian,
            total_tf: harianTf,
            total_cash: harianCash,
            grand_total: harianTotal,
        },
        pelunasan: {
            data: dataPelunasan,
            total_tf: pelunasanTf,
            total_cash: pelunasanCash,
            grand_total: pelunasanTf + pelunasanCash,
        },
        rekap: {
            data_per_tanggal: rekapValues,
            total_bulan: totalRekapNominal,
            total_bulan_tf: totalRekapTf,
            total_bulan_cash: totalRekapCash,
            total_transaksi_all: totalRekapTransaksi,
        },
    };
}

async function transferLink(name, row) {
    const base = env.uploadUrl + '/image/buktitf/';
    if (files.validFile(row.img)) {
        const target = files.paths('buktitf', name, row.date, row.img);
        if (
            await fs.stat(target.file).then(
                () => true,
                () => false
            )
        )
            return files.datedFolder(base, name, row.date) + row.img;
        if (
            await fs.stat(target.fallback).then(
                () => true,
                () => false
            )
        )
            return base + files.storeFolder(name) + '/' + row.img;
    }
    return base + 'errortf.png';
}

const ReportController = {
    async index(req, res, next) {
        return endpoint(async (req) => {
            const store = req.user.store_id,
                today = todayDate(),
                start = today.slice(0, 7) + '-01 00:00:00';
            const last = new Date(
                Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)
            ).getUTCDate();
            const end = today.slice(0, 7) + '-' + last + ' 23:59:59';
            const summary = (await Report.getPaymentSummary(store, today, start, end)) || {};
            const products = await Report.getProductSales(store, start, end);
            let total = 0,
                max = 0,
                top = '-',
                sales = 0,
                salesName = '-';
            for (const row of products) {
                const qty = Math.trunc(Number(row.total_qty));
                total += qty;
                if (qty > max) {
                    max = qty;
                    top = row.name;
                }
                if (Number(row.total_omset) > sales) {
                    sales = Number(row.total_omset);
                    salesName = row.name;
                }
            }
            const unused = await Report.getUnusedProducts(
                store,
                products.map((row) => row.product_id)
            );
            const debt = await Report.getDebtSummary(store),
                finance = (await Report.getLatestFinance(store)) || {};
            return {
                cashTotal: Number(summary.cash_total || 0),
                tfTotal: Number(summary.tf_total || 0),
                jumlahPembayaranHarian: Number(summary.jml_harian || 0),
                jumlahPembayaranBulanan: Number(summary.jml_bulanan || 0),
                omsetHarian: Number(summary.nom_harian || 0),
                omsetBulanan: Number(summary.nom_bulanan || 0),
                productSold: total,
                piutang: Number(debt.count),
                totalHutang: Number(debt.amount),
                omsetOffline: Number(finance.omset_offline || 0),
                omsetOnline: Number(finance.omset_online || 0),
                topProductName: top,
                topProductQty: max,
                topSalesName: salesName,
                topSalesOmset: sales,
                topUserName: (await Report.getTopPickupUser(store, start, end))?.name ?? '-',
                topCustomerName: (await Report.getTopOrderUser(store, start, end))?.name ?? '-',
                usedItem: products.slice(0, 3).map((row) => row.name),
                unusedItem: unused.map((row) => row.name),
            };
        })(req, res, next);
    },
    async allDetailOrderByIntervalDate(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req),
                items = await req.order.getDetailedOrderByIntervalDate(
                    req.user.store_id,
                    startDate,
                    endDate,
                    req.report
                );
            const customers = Object.create(null),
                titles = Object.create(null);
            for (const item of items) {
                const customer =
                        item.customer_name && item.customer_name !== '0'
                            ? item.customer_name
                            : 'Tanpa Nama',
                    title = item.judul && item.judul !== '0' ? item.judul : 'Item Tidak Diketahui';
                (customers[customer] ??= []).push(item);
                (titles[title] ??= []).push(item);
            }
            return {
                transaksi_konsumen: phpMap(customers),
                transaksi_item: phpMap(titles),
            };
        })(req, res, next);
    },
    async piutang(req, res, next) {
        return endpoint(async (req) => {
            const data = await Report.getReceivables(req.user.store_id);
            return {
                data,
                total: data.reduce((sum, row) => sum + Number(row.hutang), 0),
            };
        })(req, res, next);
    },
    async myPiutang(req, res, next) {
        return endpoint(async (req) => {
            const data = await Report.getReceivablesByUser(
                req.user.store_id,
                req.user.user_id
            );
            return {
                data,
                total: data.reduce((sum, row) => sum + Number(row.hutang), 0),
            };
        })(req, res, next);
    },
    async myUnpickedOrders(req, res, next) {
        return endpoint(async (req) => {
            const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
            const limit = 25;
            const result = await Report.getUnpickedOrdersByUser(
                req.user.store_id,
                req.user.user_id,
                page,
                limit
            );
            return {
                ...result,
                page,
                limit,
                total_pages: Math.ceil(result.total / limit),
            };
        })(req, res, next);
    },
    async myMaklunOut(req, res, next) {
        return endpoint(async (req) => {
            const now = dateTime();
            const [year, month] = now.slice(0, 7).split('-').map(Number);
            const start = `${year}-${String(month).padStart(2, '0')}-01`;
            const nextMonth = month === 12 ? new Date(year + 1, 0, 1) : new Date(year, month, 1);
            const nextStart = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-01`;
            const data = await Report.getMaklunOutByUser(
                req.user.store_id,
                req.user.user_id,
                start,
                nextStart
            );
            const ids = [
                ...new Set(
                    data.flatMap((row) =>
                        String(row.finishing || '')
                            .split(',')
                            .map((id) => id.trim())
                            .filter((id) => /^\d+$/.test(id))
                    )
                ),
            ];
            const names = new Map(
                (await Report.getMaklunFinishingNames(ids)).map((row) => [
                    String(row.finishing_id),
                    row.name,
                ])
            );
            const prices = new Map(
                (await Report.getMaklunFinishingPrices(ids)).map((row) => [
                    String(row.finishing_id),
                    row,
                ])
            );
            Maklun.process(data, names, prices);
            return {
                data,
                start,
                end: nextStart,
            };
        })(req, res, next);
    },
    async myStatistics(req, res, next) {
        return endpoint(async (req) => {
            const now = dateTime();
            const [year, month] = now.slice(0, 7).split('-').map(Number);
            const start = `${year}-${String(month).padStart(2, '0')}-01`;
            const nextMonth = month === 12 ? new Date(year + 1, 0, 1) : new Date(year, month, 1);
            const end = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-01`;
            const rows = await Report.getEmployeeActivityCountsByUser(
                req.user.store_id,
                req.user.user_id,
                start,
                end
            );
            const mine = rows.reduce((result, row) => {
                result[row.activity] = Number(row.total) || 0;
                return result;
            }, {});
            return {
                receiver: mine.receiver || 0,
                setting: mine.setting || 0,
                pickup: mine.pickup || 0,
                start,
                end,
            };
        })(req, res, next);
    },
    async transactionsCapture(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req),
                rawPayments = await Report.getPaymentsByIntervalDate(
                    req.user.store_id,
                    startDate,
                    endDate
                );
            const dpResult = await Report.getFirstPayments([
                ...new Set(rawPayments.map((row) => row.order_id)),
            ]);
            return captureData(rawPayments, dpResult);
        })(req, res, next);
    },
    async transactionsDaily(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req),
                rawPayments = await Report.getPaymentsByIntervalDate(
                    req.user.store_id,
                    startDate,
                    endDate
                );
            const dpResult = await Report.getFirstPayments([
                ...new Set(rawPayments.map((row) => row.order_id)),
            ]);
            const dpData = Object.fromEntries(dpResult.map((row) => [row.order_id, row]));
            const data = [];
            let totalTf = 0;
            let totalCash = 0;
            rawPayments.forEach((rowOrig) => {
                const row = { ...rowOrig };
                const oid = row.order_id;
                const status = String(row.status).toUpperCase();
                const pCount = dpData[oid]?.total_frekuensi_bayar || 1;
                const tanggalBayar = String(row.payment_date).slice(0, 10);
                const tanggalOrder = String(row.order_date).slice(0, 10);
                const nominal = Number(row.nominal);
                const method = String(row.payment_method || '').trim().toUpperCase();
                let statusLabel;
                if (status === 'LUNAS' && pCount > 1) statusLabel = 'PELUNASAN';
                else if (status === 'DP') statusLabel = 'BAYAR DP';
                else if (tanggalBayar > tanggalOrder) statusLabel = 'PELUNASAN';
                else statusLabel = 'LUNAS';
                row.status_label = statusLabel;
                if (method === 'TF') totalTf += nominal;
                else totalCash += nominal;
                data.push(row);
            });
            return {
                harian: {
                    data,
                    total_tf: totalTf,
                    total_cash: totalCash,
                    grand_total: totalTf + totalCash,
                },
            };
        })(req, res, next);
    },
    async transactionsMonthly(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req),
                rows = await Report.getMonthlyTransactionSummary(
                    req.user.store_id,
                    startDate,
                    endDate
                );
            const dataPerTanggal = rows.map((row) => ({
                tanggal: String(row.tanggal).slice(0, 10),
                total_nominal: Number(row.total_nominal) || 0,
                jumlah_order: Number(row.jumlah_order) || 0,
                jumlah_transaksi: Number(row.jumlah_transaksi) || 0,
                CASH: Number(row.CASH) || 0,
                TF: Number(row.TF) || 0,
            }));
            const totals = rows[0] || {};
            return {
                rekap: {
                    data_per_tanggal: dataPerTanggal,
                    total_bulan: Number(totals.total_bulan) || 0,
                    total_bulan_tf: Number(totals.total_bulan_tf) || 0,
                    total_bulan_cash: Number(totals.total_bulan_cash) || 0,
                    total_transaksi_all: Number(totals.total_transaksi_all) || 0,
                },
            };
        })(req, res, next);
    },
    async transactionsSettlement(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req),
                rows = await Report.getSettlementTransactions(
                    req.user.store_id,
                    startDate,
                    endDate
                );
            const data = [];
            let totalTf = 0;
            let totalCash = 0;
            rows.forEach((rowOrig) => {
                const row = { ...rowOrig };
                const nominal = Number(row.nominal);
                const method = String(row.payment_method || '').trim().toUpperCase();
                const punyaDp = Number(row.total_frekuensi_bayar) > 1;
                row.status_label = 'PELUNASAN';
                row.dp_nominal = punyaDp ? row.dp_nominal : 0;
                row.dp_method = punyaDp ? row.dp_method : '-';
                row.dp_date = punyaDp ? row.dp_date : '-';
                if (method === 'TF') totalTf += nominal;
                else totalCash += nominal;
                data.push(row);
            });
            return {
                pelunasan: {
                    data,
                    total_tf: totalTf,
                    total_cash: totalCash,
                    grand_total: totalTf + totalCash,
                },
            };
        })(req, res, next);
    },
    async orderAnalysis(req, res, next) {
        return endpoint(async (req) => {
            const store = req.user.store_id;
            const rows30 = await Report.getOrderChart30(store),
                rows365 = await Report.getPaymentChart365(store),
                summary = (await Report.getPaymentTotals(store)) || {},
                top = (await Report.getTopCustomer(store)) || {};
            return {
                chart_30: {
                    tanggal: rows30.map((row) => row.tanggal),
                    jumlah: rows30.map((row) => Number(row.jumlah_order)),
                    total: rows30.map((row) => Number(row.total_order)),
                },
                chart_365: {
                    bulan: rows365.map((row) => row.bulan),
                    jumlah: rows365.map((row) => Number(row.jumlah_order)),
                    total: rows365.map((row) => Number(row.total_order)),
                },
                summary: {
                    total_30: Number(summary.total30 || 0),
                    total_today: Number(summary.total_today || 0),
                    top_customer: top.customer_name ?? '-',
                    top_total: Number(top.total || 0),
                },
            };
        })(req, res, next);
    },
    async transactionsDetail(req, res, next) {
        return endpoint(async (req, db) => {
            const { startDate, endDate, search } = ReportRequest.dateRange(req);
            const orders = await Report.getTransactionOrders(
                    req.user.store_id,
                    startDate,
                    endDate,
                    search
                ),
                ids = orders.map((row) => row.order_id);
            const itemsByOrder = Object.create(null),
                paymentsByOrder = Object.create(null),
                transfersByOrder = Object.create(null),
                notesByOrder = Object.create(null);
            for (const item of await Report.getTransactionItems(ids))
                (itemsByOrder[item.order_id] ??= []).push(item);
            for (const payment of await Report.getOrderPayments(ids))
                (paymentsByOrder[payment.order_id] ??= []).push(payment);
            if (ids.length) {
                const [[store]] = await db.query('SELECT name FROM stores WHERE store_id=?', [
                    req.user.store_id,
                ]);
                const name = req.user.store_name ?? store?.name ?? 'Toko';
                for (const transfer of await Report.getOrderTransfers(ids)) {
                    transfer.img_link = await transferLink(name, transfer);
                    (transfersByOrder[transfer.order_id] ??= []).push(transfer);
                }
            }
            for (const note of await Report.getOrderNotes(ids))
                notesByOrder[note.order_id] = note.note;
            return {
                orders,
                itemsByOrder: phpMap(itemsByOrder),
                paymentsByOrder: phpMap(paymentsByOrder),
                transfersByOrder: phpMap(transfersByOrder),
                notesByOrder: phpMap(notesByOrder),
            };
        })(req, res, next);
    },
    async omsetItem(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req);
            const [rows, finishingRows] = await Promise.all([
                req.finance.getOmsetItemRowsByIntervalDate(
                    req.user.store_id,
                    startDate,
                    endDate
                ),
                req.finance.getOmsetFinishingRowsByIntervalDate(
                    req.user.store_id,
                    startDate,
                    endDate
                ),
            ]);
            return aggregateOmsetItems(rows, finishingRows);
        })(req, res, next);
    },
    async productUsed(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req);
            const rows = await Product.getMaterialUsageRowsByIntervalDate(
                req.user.store_id,
                startDate,
                endDate
            );
            return aggregateMaterialUsage(rows);
        })(req, res, next);
    },
    async statistics(req, res, next) {
        return endpoint(async (req, db) => {
            const { startDate, endDate } = ReportRequest.dateRange(req),
                store = req.user.store_id,
                users = await User.getUsersInitial(store);
            const receiverCounts = Object.create(null),
                pickupCounts = Object.create(null),
                settingCounts = Object.create(null),
                omsetPerUser = Object.create(null);
            const counters = {
                receiver: receiverCounts,
                pickup: pickupCounts,
                setting: settingCounts,
            };
            for (const row of await Report.getEmployeeActivityCounts(store, startDate, endDate)) {
                const target = counters[row.activity];
                if (target && users?.[row.user_id] != null) {
                    target[row.user_id] = Number(row.total);
                }
            }
            for (const row of await Report.getUserPaymentsFast(store, startDate, endDate))
                omsetPerUser[row.user_id] =
                    (omsetPerUser[row.user_id] || 0) +
                    Number(row.nominal) / String(row.order_id).split(',').length;
            return {
                users,
                receiverCounts: phpMap(receiverCounts),
                pickupCounts: phpMap(pickupCounts),
                settingCounts: phpMap(settingCounts),
                omsetPerUser: phpMap(omsetPerUser),
            };
        })(req, res, next);
    },
    async orderArchive(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req),
                archive = await req.order.getOrderArchive(
                    req.user.store_id,
                    startDate,
                    endDate,
                    req.report
                ),
                result = Object.create(null);
            const fields = [
                'deleted_order_item_id',
                'order_item_id',
                'product_id',
                'judul',
                'finishing',
                'finishing_names',
                'size',
                'quantity',
                'unit',
                'amount',
            ];
            for (const row of archive) {
                const id = row.order_id ?? '';
                if (!result[id])
                    result[id] = {
                        ...row,
                        items: [],
                    };
                if (row.deleted_order_item_id != null)
                    result[id].items.push(
                        Object.fromEntries(fields.map((field) => [field, row[field]]))
                    );
                for (const field of fields) delete result[id][field];
            }
            return phpMap(result);
        })(req, res, next);
    },
    async maklun(req, res, next) {
        return endpoint(async (req) => {
            const { startDate, endDate } = ReportRequest.dateRange(req);
            return Maklun.getData(req.user.store_id, startDate, endDate);
        })(req, res, next);
    },
};

module.exports = ReportController;
