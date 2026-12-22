const BusinessError = require('../../utils/BusinessError');
const { dateTime } = require('../../utils/orderValues');
const { validateDateRange } = require('../../utils/dateRange');

function id(value, message = 'ID tidak valid.', min = 1) {
    if (
        !['string', 'number'].includes(typeof value) ||
        !/^\d+$/.test(String(value)) ||
        !Number.isSafeInteger(Number(value)) ||
        Number(value) < min
    )
        throw new BusinessError(message);
    return Number(value);
}
function text(value = '') {
    if (typeof value !== 'string') throw new BusinessError('Data formulir tidak valid.');
    return value.trim();
}
function date(value) {
    const input = text(value).replace('T', ' '),
        result =
            input.length === 10
                ? input + ' 00:00:00'
                : input.length === 16
                  ? input + ':00'
                  : input;
    const parsed = new Date(result.replace(' ', 'T') + 'Z');
    if (
        !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(result) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 19).replace('T', ' ') !== result
    )
        throw new BusinessError('Tanggal tidak valid.');
    return result;
}
function interval(query) {
    const today = dateTime().slice(0, 10),
        start = String(query.start_date ?? '').trim() || today,
        end = String(query.end_date ?? '').trim() || today;
    date(start + ' 00:00:00');
    date(end + ' 23:59:59');
    validateDateRange(start, end);
    return {
        start,
        end,
        from: start + ' 00:00:00',
        until: end + ' 23:59:59',
        page: Math.max(1, parseInt(query.page, 10) || 1),
        limit: Math.min(1000, Math.max(1, parseInt(query.limit, 10) || 25)),
        search: text(query.search ?? ''),
    };
}
module.exports = { id, text, date, interval };
