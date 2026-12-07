const BusinessError = require('./BusinessError');

const limit = 999999999999999999n;

function conflict(message) {
    const error = new BusinessError(message);
    error.status = 409;
    return error;
}

function units(value, strict = false) {
    if (
        !['number', 'string'].includes(typeof value) ||
        (typeof value === 'number' && !Number.isFinite(value))
    )
        return null;
    const text = (typeof value === 'number' ? value.toFixed(10) : value).trim();
    if (text.length > 128) return null;
    const match = text.match(/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d{1,3}))?$/);
    if (!match) return null;
    let whole = match[2] ?? '0',
        fraction = match[2] !== undefined ? match[3] || '' : match[4] || '',
        exponent = Number(match[5] || 0);
    if (Math.abs(exponent) > 30) return null;
    const digits = whole + fraction,
        point = whole.length + exponent;
    if (point <= 0) {
        whole = '0';
        fraction = '0'.repeat(-point) + digits;
    } else if (point >= digits.length) {
        whole = digits + '0'.repeat(point - digits.length);
        fraction = '';
    } else {
        whole = digits.slice(0, point);
        fraction = digits.slice(point);
    }
    whole = whole.replace(/^0+/, '') || '0';
    fraction = fraction.replace(/0+$/, '');
    if (whole.length > 14 || (strict && fraction.length > 4)) return null;
    fraction = fraction.padEnd(5, '0');
    let result = BigInt(whole) * 10000n + BigInt(fraction.slice(0, 4));
    if (Number(fraction[4]) >= 5) result++;
    if (result > limit) return null;
    return match[1] === '-' ? -result : result;
}

function read(value) {
    const result = units(value ?? 0);
    if (result === null)
        throw conflict(
            'Nilai stok lama tidak valid atau terlalu besar. Periksa data stok terlebih dahulu.'
        );
    return result;
}

function sum(left, right) {
    const result = left + right;
    if (result > limit || result < -limit)
        throw conflict('Jumlah stok melampaui batas yang didukung.');
    return result;
}

function decimal(value) {
    const abs = value < 0n ? -value : value;
    return (value < 0n ? '-' : '') + abs / 10000n + '.' + String(abs % 10000n).padStart(4, '0');
}

const number = (value) => Number(value) / 10000;

module.exports = {
    units,
    read,
    sum,
    decimal,
    number,
    conflict,
};
