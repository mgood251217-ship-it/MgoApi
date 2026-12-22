const BusinessError = require('../utils/BusinessError');
const { dateTime } = require('../utils/orderValues');
const { moneyInputDecimal } = require('../utils/money');
const { validateDateRange } = require('../utils/dateRange');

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

function input(body) {
    return { amount: nominal(body), date: dateOnly(body.date), info: information(body) };
}
function interval(query) {
    const today = dateTime().slice(0, 10);
    const start = dateOnly(query.start_date ?? today),
        end = dateOnly(query.end_date ?? today);
    validateDateRange(start, end);
    return { start, end };
}

module.exports = { input, interval, dateOnly };
