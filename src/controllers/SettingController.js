const SettingRequest = require('../requests/SettingRequest');

const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const Setting = require('../models/Setting');
const { success, error } = require('../utils/response');

// Metode PHP lama tetap diterjemahkan, tetapi tidak memiliki route API admin saat ini.

const SettingController = {
    async changeTheme(req, res) {
        if (req.body.mode == null) {
            if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
            return error(res, 'Gagal menyimpan data ke database', 200, []);
        }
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
        if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
        if (!result) return error(res, 'Gagal menyimpan data ke database', 200, []);
        return success(res, [], 'Tema berhasil disimpan');
    },
    async limit(req, res) {
        const userId = req.user.user_id,
            customerLimit = req.body.limit ?? 0;
        if (await Setting.cekUserSetting(userId))
            await Setting.updateOneValue(userId, 'customer_limit', customerLimit);
        else await Setting.create({ user_id: userId, customer_limit: customerLimit });
        if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
        return success(res, [], 'Berhasil diperbarui.');
    },
    async updatePreviewPrint(req, res) {
        const userId = req.user.user_id;
        if (await Setting.cekUserSetting(userId)) {
            const previous = Number(await Setting.getOneValue(userId, 'preview_print'));
            await Setting.updateOneValue(userId, 'preview_print', previous === 1 ? 0 : 1);
        } else await Setting.create({ user_id: userId, preview_print: 1 });
        if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
        return success(res, [], 'Berhasil diperbarui.');
    },
};

module.exports = SettingController;
