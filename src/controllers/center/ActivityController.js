const Input = require('../../requests/center/StockRequest');
const ActivityReport = require('../../models/center/ActivityReport');
const Tier = require('../ProductPriceTierController');
const transaction = require('../../utils/centerTransaction');

const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
const labels = {
    customer_name: 'Pelanggan',
    nomorator: 'Nota',
    payment_id: 'ID Pembayaran',
    expenditure_id: 'ID Pengeluaran',
    income_id: 'ID Pemasukan',
    information: 'Keterangan',
    nominal: 'Nominal',
    payment_method: 'Metode Pembayaran',
    date: 'Tanggal',
    expenditure_category_id: 'ID Kategori',
};
function describe(row) {
    let data;
    try {
        data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
    } catch {
        data = null;
    }
    if (row.type_title && data && typeof data === 'object') {
        delete data.customer_name;
        delete data.nomorator;
        if (row.context_customer_name != null) {
            data.customer_name = row.context_customer_name;
            data.nomorator = row.context_nomorator;
        }
        row.title = data.legacy_title ?? row.type_title;
        const lines = [];
        for (const [key, label] of Object.entries(labels))
            if (data[key] != null && ['string', 'number', 'boolean'].includes(typeof data[key]))
                lines.push(label + ': ' + data[key]);
        for (const [key, change] of Object.entries(data.changes || {}))
            if (labels[key] && change && typeof change === 'object')
                lines.push(
                    labels[key] + ': ' + (change.before ?? '-') + ' => ' + (change.after ?? '-')
                );
        row.message = data.legacy_message ?? lines.join('\n');
    }
    delete row.context_customer_name;
    delete row.context_nomorator;
    delete row.type_title;
    return row;
}
async function archives(store, ids) {
    const rows = await ActivityReport.archives(store, ids),
        items = Tier.describe(await ActivityReport.archiveItems(store, ids), 4);
    return rows.map((r) => ({
        ...r,
        items: items.filter((i) => Number(i.order_id) === Number(r.order_id)),
    }));
}

const ActivityController = {
    async index(req, res) {
        return success(
            res,
            await transaction(async (db) => {
                const input = Input.interval(req.query),
                    stores = await ActivityReport.stores(),
                    store = Input.id(
                        req.query.store_id ?? stores[0]?.store_id ?? 0,
                        'Toko tidak valid.',
                        0
                    );
                if (stores.length && !stores.some((s) => Number(s.store_id) === store))
                    throw new BusinessError('Toko tidak ditemukan.');
                const until = new Date(input.end + 'T00:00:00Z');
                until.setUTCDate(until.getUTCDate() + 1);
                let data = { total: 0, totalPages: 1, page: 1, events: [] };
                if (store)
                    data = await ActivityReport.events(
                        store,
                        input.from,
                        until.toISOString().slice(0, 10) + ' 00:00:00',
                        input.page
                    );
                const activities = (
                        await ActivityReport.activities(
                            store,
                            data.events.filter((e) => e.type === 'activity').map((e) => e.id)
                        )
                    ).map(describe),
                    saved = await archives(
                        store,
                        data.events.filter((e) => e.type === 'archive').map((e) => e.id)
                    ),
                    byId = new Map([
                        ...activities.map((r) => ['activity:' + r.activity_id, r]),
                        ...saved.map((r) => ['archive:' + r.order_id, r]),
                    ]);
                const rows = data.events.flatMap((e) =>
                    byId.has(e.type + ':' + e.id)
                        ? [
                              {
                                  ...byId.get(e.type + ':' + e.id),
                                  type: e.type,
                                  event_date: e.event_date,
                              },
                          ]
                        : []
                );
                let selectedArchive = null;
                if (req.query.archive_order_id != null) {
                    selectedArchive =
                        (await archives(store, [Input.id(req.query.archive_order_id)], db))[0] ??
                        null;
                    if (!selectedArchive)
                        throw new BusinessError('Arsip order tidak ditemukan pada toko ini.');
                }
                return {
                    stores,
                    store,
                    start: input.start,
                    end: input.end,
                    rows,
                    total: data.total,
                    totalPages: data.totalPages,
                    page: data.page,
                    limit: 50,
                    selectedArchive,
                };
            }, true)
        );
    },
};

module.exports = ActivityController;
