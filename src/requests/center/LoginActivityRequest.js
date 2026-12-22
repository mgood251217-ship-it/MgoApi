const { dateTime } = require('../../utils/orderValues');
const BusinessError = require('../../utils/BusinessError');
const { validateDateRange } = require('../../utils/dateRange');

function date(value) {
    if (typeof value !== 'string') throw new BusinessError('Tanggal tidak valid.');
    const parsed = new Date(value + 'T00:00:00Z');
    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== value
    )
        throw new BusinessError('Tanggal tidak valid. Gunakan format YYYY-MM-DD.');
    return value;
}
function validate(query) {
    const start = date(query.start_date ?? dateTime().slice(0, 10)),
        end = date(query.end_date ?? dateTime().slice(0, 10));
    if (start > end) throw new BusinessError('Tanggal awal tidak boleh melewati tanggal akhir.');
    validateDateRange(start, end);
    const store = query.store_id ?? 0,
        source = query.source ?? '';
    if (
        !['string', 'number'].includes(typeof store) ||
        !/^(0|[1-9]\d*)$/.test(String(store)) ||
        !Number.isSafeInteger(Number(store))
    )
        throw new BusinessError('Toko tidak valid.');
    if (source !== '' && !['WEB', 'DESKTOP', 'MOBILE'].includes(source))
        throw new BusinessError('Sumber login tidak valid.');
    const until = new Date(end + 'T00:00:00Z');
    until.setUTCDate(until.getUTCDate() + 1);
    return {
        start,
        end,
        store: Number(store),
        source,
        page: Math.max(1, parseInt(query.page, 10) || 1),
        from: start + ' 00:00:00',
        until: until.toISOString().slice(0, 10) + ' 00:00:00',
    };
}
module.exports = { validate };
