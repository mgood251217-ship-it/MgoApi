const Input = require('./CatalogRequest');
const { dateTime } = require('../../utils/orderValues');
const BusinessError = require('../../utils/BusinessError');
const { validateDateRange } = require('../../utils/dateRange');
function day(value = dateTime().slice(0, 10)) {
    if (typeof value !== 'string') throw new BusinessError('Tanggal tidak valid.');
    Input.date(value + ' 00:00:00');
    return value;
}
function period(query) {
    const start = day(query.start_date),
        end = day(query.end_date);
    if (start > end) throw new BusinessError('Tanggal awal tidak boleh melewati tanggal akhir.');
    validateDateRange(start, end);
    const until = new Date(end + 'T00:00:00Z');
    until.setUTCDate(until.getUTCDate() + 1);
    return {
        start,
        end,
        from: start + ' 00:00:00',
        through: end + ' 23:59:59',
        until: until.toISOString().slice(0, 10) + ' 00:00:00',
    };
}
function text(value = '', max = 60000, required = false) {
    const result = Input.text(value);
    if (Buffer.byteLength(result) > max || (required && !result))
        throw new BusinessError('Isian wajib diisi atau terlalu panjang.');
    return result;
}
function tutorial(input) {
    const title = text(input.title, 800, true),
        category = text(input.category, 400),
        content = text(input.content, 1000000, true);
    if ([...title].length > 200 || [...category].length > 100)
        throw new BusinessError('Judul maksimal 200 dan kategori 100 karakter.');
    return { title, category, content };
}
function entries(input) {
    if (!Array.isArray(input.items) || !input.items.length || input.items.length > 5000)
        throw new BusinessError('Isi daftar pengecekan yang valid.');
    const seen = new Set();
    return input.items.map((row) => {
        if (!row || typeof row !== 'object')
            throw new BusinessError('Item pengecekan tidak valid.');
        const id = Input.id(row.id),
            kind = row.kind ?? 'item',
            key = kind + ':' + id;
        if (!['item', 'group'].includes(kind) || seen.has(key))
            throw new BusinessError('Item pengecekan tidak valid atau berulang.');
        seen.add(key);
        return {
            id,
            kind,
            status: ['ok', 'not_ok'].includes(row.status) ? row.status : null,
            notes: text(row.notes),
        };
    });
}
module.exports = { ...Input, day, period, text, tutorial, entries };
