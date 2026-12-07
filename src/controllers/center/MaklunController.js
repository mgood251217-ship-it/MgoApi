const { read } = require('./CatalogContext');
const Input = require('../../requests/center/StockRequest');
const Stores = require('../../models/center/Store');
const Report = require('../../models/Report');
const Maklun = require('../MaklunReportController');
const BusinessError = require('../../utils/BusinessError');
const index = read(async ({ req, db, stores, store }) => {
    const input = Input.interval(req.query),
        tab = req.query.tab ?? 'masuk';
    if (!['masuk', 'keluar'].includes(tab)) throw new BusinessError('Jenis maklun tidak valid.');
    const model = Report.forConnection({
            query: (sql, values) => db.query(typeof sql === 'string' ? sql : sql.sql, values),
        }),
        report = store
            ? await new Maklun(model).getData(store, input.from, input.until)
            : { maklunIn: [], maklunOut: [] },
        all = report[tab === 'masuk' ? 'maklunIn' : 'maklunOut'],
        totalPages = Math.max(1, Math.ceil(all.length / 50)),
        page = Math.min(input.page, totalPages);
    return {
        destinations: tab === 'keluar' ? await new Stores(db).visible('ALL') : [],
        stores,
        store,
        start: input.start,
        end: input.end,
        tab,
        rows: all.slice((page - 1) * 50, page * 50),
        counts: { masuk: report.maklunIn.length, keluar: report.maklunOut.length },
        total: all.reduce((n, r) => n + Number(r.jumlah_harga_calc || 0), 0),
        page,
        totalPages,
    };
});
module.exports = { index };
