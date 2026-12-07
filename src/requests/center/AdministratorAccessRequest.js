const { keys } = require('../../utils/centerPermissions');
const BusinessError = require('../../utils/BusinessError');

function validate(body) {
    const id = Number(body.administrator_id),
        selected = body.permissions ?? [];
    if (
        !['string', 'number'].includes(typeof body.administrator_id) ||
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !Array.isArray(selected) ||
        selected.some((key) => typeof key !== 'string' || !keys.includes(key))
    )
        throw new BusinessError('Administrator atau pilihan izin tidak valid.');
    return { id, selected };
}
module.exports = { validate };
