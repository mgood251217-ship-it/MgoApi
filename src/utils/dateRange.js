const BusinessError = require('./BusinessError');

const MAX_RANGE_DAYS = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

function dateValue(value) {
    const text = String(value ?? '').slice(0, 10),
        parsed = new Date(text + 'T00:00:00Z');
    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== text
    )
        throw new BusinessError('Tanggal tidak valid.');
    return parsed.getTime();
}

function validateDateRange(start, end, maxDays = MAX_RANGE_DAYS) {
    const from = dateValue(start),
        through = dateValue(end),
        days = Math.floor((through - from) / DAY_MS) + 1;
    if (days <= 0) throw new BusinessError('Tanggal awal tidak boleh melewati tanggal akhir.');
    if (days > maxDays)
        throw new BusinessError('Rentang tanggal maksimal ' + maxDays + ' hari per pencarian.');
    return days;
}

module.exports = { MAX_RANGE_DAYS, validateDateRange };
