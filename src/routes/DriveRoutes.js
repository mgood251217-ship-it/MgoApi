const router = require('express').Router();
router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    next();
});
const { protect, all } = require('../middleware/CenterAuthMiddleware');
const Drive = require('../utils/googleDrive');
const handler = require('../middleware/asyncHandler');
const { success } = require('../utils/response');
router.get(
    '/callback',
    handler(async (req, res) => {
        await Drive.callback(req.query.state, req.query.code);
        res.type('text').send(
            'Google Drive berhasil dihubungkan. Tutup tab ini dan kembali ke MGO.'
        );
    })
);
router.get(
    '/status',
    protect,
    all,
    handler(async (req, res) => {
        const [[row]] = await require('../config/db').query(
            'SELECT refresh_token IS NOT NULL AS connected FROM mgo_drive_connection WHERE id=1'
        );
        return success(res, {
            configured: Drive.configured(),
            connected: !!row?.connected,
            redirect_uri: Drive.redirect(),
        });
    })
);
router.post(
    '/connect',
    protect,
    all,
    handler(async (req, res) => success(res, { url: await Drive.authorize() }))
);
module.exports = router;
