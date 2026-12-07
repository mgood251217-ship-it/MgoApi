const BusinessError = require('../utils/BusinessError');
const { paymentInputCents } = require('../utils/money');

function orderId(value) {
    return ['string', 'number'].includes(typeof value) &&
        /^[1-9][0-9]*$/.test(String(value)) &&
        Number.isSafeInteger(Number(value))
        ? Number(value)
        : 0;
}

function nominal(body) {
    return paymentInputCents(body.nominal ?? 0);
}
function validateNominal(nominal, settle) {
    if (nominal === null || nominal <= 0n || nominal > 999999999999999n)
        throw new BusinessError(settle ? 'Sudah Lunas' : 'Nominal Invalid');
}
function method(body, settle) {
    const method = settle ? body.lunas_method : (body.payment_method ?? '');
    if (typeof method !== 'string' || !['CASH', 'TF'].includes(method.toUpperCase()))
        throw new BusinessError('Metode pembayaran tidak valid.');
    return method;
}
function validateCreate(body) {
    const id = orderId(body.order_id);
    if (!id) throw new BusinessError('Order tidak ditemukan');
    return id;
}

module.exports = { orderId, validateCreate, nominal, validateNominal, method };
