const BusinessError = require('../utils/BusinessError');

function validate(input) {
    const value = input.product_variant_id === '' ? 0 : (input.product_variant_id ?? 0);
    if (
        !['string', 'number'].includes(typeof value) ||
        !/^\d+$/.test(String(value)) ||
        Number(value) > 2147483647
    )
        throw new BusinessError('Pilihan varian tidak valid.');
    const id = Number(value);
    return id;
}

module.exports = { validate };
