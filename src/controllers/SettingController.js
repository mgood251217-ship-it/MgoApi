const SettingRequest = require('../requests/SettingRequest');

const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const Setting = require('../models/Setting');
const { success: sendSuccess, error: sendError } = require('../utils/response');

function respond(req, res, ok, message, data = [], status = 200) {
    if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
    return ok
        ? sendSuccess(res, data, message, status)
        : sendError(res, message, status, data);
}

// Metode PHP lama tetap diterjemahkan, tetapi tidak memiliki route API admin saat ini.

const SettingController = {
    async changeTheme(req, res) {
        if (req.body.mode == null)
            return respond(req, res, false, 'Gagal menyimpan data ke database');
        const userId = req.user.user_id,
            mode = SettingRequest.themeMode(req.body.mode);
        const result = (await Setting.cekUserSetting(userId))
            ? await Setting.updateOneValue(userId, 'mode', mode)
            : await Setting.create({
                  user_id: userId,
                  mode,
                  preview_print: 0,
                  customer_limit: 0,
              });
        return respond(
            req,
            res,
            !!result,
            result ? 'Tema berhasil disimpan' : 'Gagal menyimpan data ke database'
        );
    },
    async limit(req, res) {
        const userId = req.user.user_id,
            customerLimit = req.body.limit ?? 0;
        if (await Setting.cekUserSetting(userId))
            await Setting.updateOneValue(userId, 'customer_limit', customerLimit);
        else await Setting.create({ user_id: userId, customer_limit: customerLimit });
        return respond(req, res, true, 'Berhasil diperbarui.');
    },
    async updatePreviewPrint(req, res) {
        const userId = req.user.user_id;
        if (await Setting.cekUserSetting(userId)) {
            const previous = Number(await Setting.getOneValue(userId, 'preview_print'));
            await Setting.updateOneValue(userId, 'preview_print', previous === 1 ? 0 : 1);
        } else await Setting.create({ user_id: userId, preview_print: 1 });
        return respond(req, res, true, 'Berhasil diperbarui.');
    },
};

module.exports = SettingController;
