const Input = require('./ManagementRequest');
const BusinessError = require('../../utils/BusinessError');
function decimal(value, places = 2, max = 9999999999999.99, positive = false) {
    const text = ['string', 'number'].includes(typeof value) ? String(value).trim() : '';
    if (
        !new RegExp('^[0-9]+(?:\\.[0-9]{1,' + places + '})?$').test(text) ||
        !Number.isFinite(Number(text)) ||
        Number(text) > max ||
        (positive && Number(text) <= 0)
    )
        throw new BusinessError(
            'Nilai harus berupa angka yang valid, maksimal ' + places + ' angka desimal.'
        );
    return text;
}
function ids(value, max = 1000) {
    if (!Array.isArray(value) || value.length > max)
        throw new BusinessError('Daftar pilihan tidak valid.');
    return [...new Set(value.map((id) => Input.id(id)))];
}
function name(value, max = 150, uppercase = false) {
    const result = Input.text(value).replace(/\s+/gu, ' ');
    if (!result || [...result].length > max)
        throw new BusinessError('Nama wajib diisi, maksimal ' + max + ' karakter.');
    return uppercase ? result.toUpperCase() : result;
}
function quantity(value) {
    const result = Input.id(value);
    if (result > 1000000) throw new BusinessError('Jumlah maksimal 1.000.000.');
    return result;
}
module.exports = { ...Input, decimal, ids, name, quantity };
