const BusinessError = require('../utils/BusinessError');
function id(value) {
    if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value)))
        throw new BusinessError('ID lampiran/order tidak valid.');
    return Number(value);
}
function file(body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const size = Number(body.size),
        mime = typeof body.mime_type === 'string' ? body.mime_type : 'application/octet-stream';
    if (
        !name ||
        [...name].length > 255 ||
        /[\x00-\x1f\/\\]/.test(name) ||
        !Number.isSafeInteger(size) ||
        size < 1 ||
        size > 500 * 1024 * 1024 ||
        mime.length > 255 ||
        /[\r\n]/.test(mime)
    )
        throw new BusinessError('Nama file tidak valid atau ukuran melebihi 500 MB.');
    return { name, size, mime_type: mime };
}
module.exports = { id, file };
