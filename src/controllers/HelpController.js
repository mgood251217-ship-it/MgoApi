const HelpRequest = require('../requests/HelpRequest');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const Model = require('../models/Help');
const db = require('../config/db');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const { success, error } = require('../utils/response');

async function upload(file) {
    const ext = HelpRequest.picture(file);
    if (ext === null) return null;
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

const multer = require('multer');

const parsePicture = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
        fields: 50,
    },
}).single('picture');

const HelpController = {
    async index(req, res) {
        const rows = await Model.getHelps(req.user.user_id),
            base = env.uploadUrl.replace(/\/+$/, '');
        for (const row of rows)
            row.picture_link =
                row.picture && row.picture !== '0'
                    ? base + '/image/help_center/' + row.picture
                    : null;
        try {
            sendMgoNotificationHeaders(res, req.user.store_id);
        } catch (error) {
            console.error('Help headers:', error.code || error.name);
        }
        return success(res, rows, 'Berhasil mengambil data pengajuan');
    },
    async create(req, res) {
        let picture = null,
            saved = false,
            uploading = true;
        try {
            picture = await upload(req.file);
            uploading = false;
            const data = HelpRequest.input(req, picture);
            await Model.createHelp(data);
            saved = true;
            try {
                sendMgoNotificationHeaders(res, req.user.store_id);
            } catch (error) {
                console.error('Help headers:', error.code || error.name);
            }
            return success(res, [], 'Berhasil mengirim pengajuan');
        } catch (err) {
            if (picture && !saved)
                await fs
                    .unlink(picture.path)
                    .catch((err) => console.error('Help cleanup:', err.code || err.name));
            if (!err.business) console.error('Help:', err.code || err.name);
            try {
                sendMgoNotificationHeaders(res, req.user.store_id);
            } catch (headerError) {
                console.error('Help headers:', headerError.code || headerError.name);
            }
            return error(
                res,
                err.business
                    ? err.message
                    : uploading
                      ? 'Gagal mengupload gambar.'
                      : 'Gagal mengirim pengajuan',
                200,
                []
            );
        }
    },
    picture(req, res, next) {
        parsePicture(req, res, (err) => {
            if (!err) return next();
            try {
                sendMgoNotificationHeaders(res, req.user.store_id);
            } catch (headerError) {
                console.error('Help headers:', headerError.code || headerError.name);
            }
            return error(
                res,
                err.code === 'LIMIT_FILE_SIZE'
                    ? 'Ukuran gambar maksimal 5MB.'
                    : 'Gagal mengupload gambar.',
                200,
                []
            );
        });
    },
};

module.exports = HelpController;
