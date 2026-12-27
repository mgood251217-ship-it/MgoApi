const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const NotificationRequest = require('../requests/NotificationRequest');
const multer = require('multer');
const pool = require('../config/db');
const Schema = require('../models/Schema');
const Controller = require('../controllers/NotificationController');
const { protect } = require('../middleware/ApiAuthMiddleware');
const asyncHandler = require('../middleware/asyncHandler');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');

const upload = multer();
const realtime = asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!NotificationRequest.realtime(req.user.store_id, req.query)) {
        return res.status(403).json({
            success: false,
            message: 'Sesi toko berubah. Muat ulang notifikasi.',
            data: [],
        });
    }
    return res.json({
        success: true,
        message: 'Success',
        data: require('../utils/notificationRealtime').credentials(req.user),
    });
});

const handle = (method) =>
    asyncHandler(async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const controller = Controller.create(pool, Schema);
        try {
            const data = await controller[method](
                req.user.store_id,
                method === 'index' ? req.query : req.body
            );
            try {
                sendMgoNotificationHeaders(res, req.user.store_id);
            } catch (error) {
                console.error('Notification headers:', error.code || error.name);
            }
            return res.json({ success: true, message: 'Success', data });
        } catch (error) {
            if (!error.business) throw error;
            return res
                .status(error.status || 400)
                .json({ success: false, message: error.message, data: [] });
        }
    });

const legacyActions = {
    notification_realtime: { method: 'GET', middlewares: [protect], handler: realtime },
    notifications: { method: 'GET', middlewares: [protect], handler: handle('index') },
    read_notification: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: handle('read'),
    },
};

const router = asyncRouter(express.Router());
router.get(
    '/notifications/realtime',
    ...legacyActions.notification_realtime.middlewares,
    legacyActions.notification_realtime.handler
);
router.get(
    '/notifications',
    ...legacyActions.notifications.middlewares,
    legacyActions.notifications.handler
);
router.put(
    '/notifications/read',
    ...legacyActions.read_notification.middlewares,
    legacyActions.read_notification.handler
);
router.legacyActions = legacyActions;
module.exports = router;
