const BusinessError = require('../../utils/BusinessError');

function id(value) {
    if (
        !['string', 'number'].includes(typeof value) ||
        !/^[1-9]\d*$/.test(String(value)) ||
        !Number.isSafeInteger(Number(value))
    )
        throw new BusinessError('Tiket tidak valid.');
    return Number(value);
}
function answer(body) {
    if (typeof body.answer !== 'string') throw new BusinessError('Jawaban tidak valid.');
    return body.answer.trim();
}
function status(body) {
    const value = typeof body.status === 'string' ? body.status.trim().toUpperCase() : '';
    if (!['SENT', 'OPEN', 'PROCESS', 'REJECT', 'ACCEPT', 'FINISHED'].includes(value))
        throw new BusinessError('Status tiket tidak valid.');
    return value;
}
module.exports = { id, answer, status };
