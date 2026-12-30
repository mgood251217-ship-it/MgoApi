const model = require('../models/Tutorial');
const env = require('../config/env');
const { success } = require('../utils/response');

const encode = (value) =>
    encodeURIComponent(value).replace(
        /[!'()*]/g,
        (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase()
    );

const TutorialController = {
    async tutorials(req, res, next) {
        return (async (req, res) => {
            const rows = await model.getTutorials(),
                base = env.uploadUrl.replace(/\/+$/, '');
            for (const row of rows) {
                row.video_url =
                    row.video_filename && row.video_filename !== '0'
                        ? base + '/video/tutorials/' + encode(row.video_filename)
                        : null;
                row.thumbnail_url =
                    row.thumbnail_filename && row.thumbnail_filename !== '0'
                        ? base + '/image/tutorials/' + encode(row.thumbnail_filename)
                        : null;
            }
            // Tutorial dapat dibaca sebelum login, sesuai route PHP.
            return success(res, rows, 'Data tutorial berhasil diambil.');
        })(req, res, next);
    },
};

module.exports = TutorialController;
