const path = require('path');
const fs = require('fs/promises');
const asyncHandler = require('../middleware/asyncHandler');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const env = require('../config/env');
const settingModel = require('../models/Setting');

function respond(req, res, ok, message, data = [], status = 200) {
    if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
    return res.status(status).json({ success: ok, message, data });
}

const appVersion = asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const filePath = env.appVersionFile || path.join(__dirname, 'version.json');
    let data;
    try {
        data = JSON.parse(await fs.readFile(filePath, 'utf8'));
    } catch (e) {
        if (['ENOENT', 'ENOTDIR'].includes(e.code))
            return respond(req, res, false, 'Version info tidak ditemukan.', [], 404);
        if (e instanceof SyntaxError)
            return respond(req, res, false, 'Format version.json tidak valid.', [], 500);
        throw e;
    }
    if (!data || typeof data !== 'object' || !Object.keys(data).length)
        return respond(req, res, false, 'Format version.json tidak valid.', [], 500);
    return respond(req, res, true, 'OK', data);
});

function themeMode(value) {
    if (value === true || value === 1) return 1;
    if (typeof value !== 'string') return 0;
    return /^[ \t\n\r\v\f]*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(value) &&
        Number(value) === 1
        ? 1
        : 0;
}

const changeTheme = asyncHandler(async (req, res) => {
    if (req.body.mode == null) return respond(req, res, false, 'Gagal menyimpan data ke database');
    const userId = req.user.user_id,
        mode = themeMode(req.body.mode);
    const result = (await settingModel.cekUserSetting(userId))
        ? await settingModel.updateOneValue(userId, 'mode', mode)
        : await settingModel.create({ user_id: userId, mode, preview_print: 0, customer_limit: 0 });
    return respond(
        req,
        res,
        !!result,
        result ? 'Tema berhasil disimpan' : 'Gagal menyimpan data ke database'
    );
});

// Metode PHP lama tetap diterjemahkan, tetapi tidak memiliki route API admin saat ini.
const limit = asyncHandler(async (req, res) => {
    const userId = req.user.user_id,
        customerLimit = req.body.limit ?? 0;
    if (await settingModel.cekUserSetting(userId))
        await settingModel.updateOneValue(userId, 'customer_limit', customerLimit);
    else await settingModel.create({ user_id: userId, customer_limit: customerLimit });
    return respond(req, res, true, 'Berhasil diperbarui.');
});
const updatePreviewPrint = asyncHandler(async (req, res) => {
    const userId = req.user.user_id;
    if (await settingModel.cekUserSetting(userId)) {
        const previous = Number(await settingModel.getOneValue(userId, 'preview_print'));
        await settingModel.updateOneValue(userId, 'preview_print', previous === 1 ? 0 : 1);
    } else await settingModel.create({ user_id: userId, preview_print: 1 });
    return respond(req, res, true, 'Berhasil diperbarui.');
});
module.exports = { appVersion, changeTheme, limit, updatePreviewPrint };
