const BusinessError = require('../utils/BusinessError');

function validate(material, finishing) {
    if (
        !['number', 'string'].includes(typeof material) ||
        !/^\d+$/.test(String(material)) ||
        Number(material) > 2147483647
    )
        throw new BusinessError('Pilihan bahan tidak valid.');
    if (!/^(?:-|\d+(?:,\d+)*)?$/.test(String(finishing).trim()))
        throw new BusinessError('Pilihan finishing tidak valid.');
}

function finishingIds(value) {
    return [
        ...new Set(
            String(value || '')
                .split(',')
                .map(Number)
                .filter((id) => Number.isInteger(id) && id > 0)
        ),
    ].sort((a, b) => a - b);
}

function normalizeSize(size) {
    const text = String(size || '')
        .replace(/[\s\p{Z}]+/gu, ' ')
        .trim();
    return text === '-' ? '' : text;
}

module.exports = { validate, finishingIds, normalizeSize };
