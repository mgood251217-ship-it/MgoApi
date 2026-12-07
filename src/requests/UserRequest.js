const BusinessError = require('../utils/BusinessError');

const upper = (value) => value.replace(/[a-z]/g, (letter) => letter.toUpperCase());

const lower = (value) => value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

function text(value = '') {
    if (typeof value !== 'string') throw new BusinessError('Data user tidak valid.');
    return value.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');
}

function validate(req) {
    const body = req.body || {},
        id = parseInt(body.user_id, 10);
    const data = {
        id: Number.isSafeInteger(id) ? id : 0,
        name: upper(text(body.name)),
        username: lower(text(body.username)),
        password: body.password ?? '',
        initial: upper(text(body.initial)),
        role: upper(text(body.role)),
        store_id: req.user.store_id,
        picture: body.old_picture ?? '',
    };
    if (!data.id) throw new BusinessError('ID user tidak ditemukan.');
    return data;
}

function password(data) {
    if (typeof data.password !== 'string') throw new BusinessError('Data user tidak valid.');
}

module.exports = { validate, password };
