const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/SettingController');

const upload = multer();
const legacyActions = {
    theme: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: controller.changeTheme,
    },
    app_version: { method: 'GET', middlewares: [], handler: controller.appVersion },
};

const router = asyncRouter(express.Router());
router.get(
    '/app/version',
    ...legacyActions.app_version.middlewares,
    legacyActions.app_version.handler
);
router.put('/settings/theme', ...legacyActions.theme.middlewares, legacyActions.theme.handler);
router.legacyActions = legacyActions;
module.exports = router;
