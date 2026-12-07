const path = require('path');
const BusinessError = require('../utils/BusinessError');

const upper = (value) =>
    String(value ?? '')
        .trim()
        .replace(/[a-z]/g, (ch) => ch.toUpperCase());

function picture(file) {
    if (!file || !file.originalname) return null;
    const ext = path.extname(file.originalname).slice(1).toLowerCase();
    if (!['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext))
        throw new BusinessError('Format gambar tidak didukung.');
    if (file.size > 5 * 1024 * 1024) throw new BusinessError('Ukuran gambar maksimal 5MB.');
    return ext;
}

function input(req, picture) {
    const data = {
        user_id: req.user.user_id,
        status: 'TERKIRIM',
        picture: picture?.filename || '',
    };
    for (const key of ['category', 'subject', 'detail', 'datetime'])
        data[key] = upper(req.body[key]);
    return data;
}

module.exports = { input, picture };
