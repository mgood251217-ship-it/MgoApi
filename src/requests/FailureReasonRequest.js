const BusinessError = require('../utils/BusinessError');

function name(value) {
    const name = value.trim().replace(/\s+/gu, ' ');
    if ([...name].length > 255 || /[\x00-\x1f\x7f]/.test(name))
        throw new BusinessError('Nama alasan kegagalan tidak valid atau melebihi 255 karakter.');
    return name;
}

module.exports = { name };
