const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const Model = require('../models/Help');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const asyncHandler = require('../middleware/asyncHandler');
const BusinessError = require('../utils/BusinessError');

const upper = (value) =>
    String(value ?? '')
        .trim()
        .replace(/[a-z]/g, (ch) => ch.toUpperCase());

function respond(req, res, success, message, data = []) {
    try {
        sendMgoNotificationHeaders(res, req.user.store_id);
    } catch (error) {
        console.error('Help headers:', error.code || error.name);
    }
    return res.json({
        success,
        message,
        data,
    });
}

const index = asyncHandler(async (req, res) => {
    const rows = await Model.getHelps(req.user.user_id),
        base = env.uploadUrl.replace(/\/+$/, '');
    for (const row of rows)
        row.picture_link =
            row.picture && row.picture !== '0' ? base + '/image/help_center/' + row.picture : null;
    return respond(req, res, true, 'Berhasil mengambil data pengajuan', rows);
});

async function upload(file) {
    if (!file || !file.originalname) return null;
    const ext = path.extname(file.originalname).slice(1).toLowerCase();
    if (!['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext))
        throw new BusinessError('Format gambar tidak didukung.');
    if (file.size > 5 * 1024 * 1024) throw new BusinessError('Ukuran gambar maksimal 5MB.');
    const filename =
            'help_' +
            crypto.randomBytes(7).toString('hex').slice(0, 13) +
            '_' +
            Math.floor(Date.now() / 1000) +
            '.' +
            ext,
        folder = path.join(env.uploadPath, 'image', 'help_center');
    await fs.mkdir(folder, {
        recursive: true,
    });
    await fs.writeFile(path.join(folder, filename), file.buffer, {
        flag: 'wx',
    });
    return {
        filename,
        path: path.join(folder, filename),
    };
}

const create = asyncHandler(async (req, res) => {
    let picture = null,
        saved = false,
        uploading = true;
    try {
        picture = await upload(req.file);
        uploading = false;
        const data = {
            user_id: req.user.user_id,
            status: 'TERKIRIM',
            picture: picture?.filename || '',
        };
        for (const key of ['category', 'subject', 'detail', 'datetime'])
            data[key] = upper(req.body[key]);
        await Model.createHelp(data);
        saved = true;
        return respond(req, res, true, 'Berhasil mengirim pengajuan');
    } catch (error) {
        if (picture && !saved)
            await fs
                .unlink(picture.path)
                .catch((err) => console.error('Help cleanup:', err.code || err.name));
        if (!error.business) console.error('Help:', error.code || error.name);
        return respond(
            req,
            res,
            false,
            error.business
                ? error.message
                : uploading
                  ? 'Gagal mengupload gambar.'
                  : 'Gagal mengirim pengajuan'
        );
    }
});
const multer = require('multer');

const parsePicture = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
        fields: 50,
    },
}).single('picture');

function picture(req, res, next) {
    parsePicture(req, res, (error) => {
        if (!error) return next();
        return respond(
            req,
            res,
            false,
            error.code === 'LIMIT_FILE_SIZE'
                ? 'Ukuran gambar maksimal 5MB.'
                : 'Gagal mengupload gambar.'
        );
    });
}

module.exports = {
    index,
    create,
    picture,
};
