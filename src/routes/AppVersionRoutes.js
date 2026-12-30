const express = require('express');
const asyncRouter = require('./asyncRouter');
const controller = require('../controllers/AppVersionController');

const legacyActions = {
    app_version: { method: 'GET', middlewares: [], handler: controller.index },
};

const router = asyncRouter(express.Router());
router.get('/app/version', ...legacyActions.app_version.middlewares, legacyActions.app_version.handler);
router.legacyActions = legacyActions;
module.exports = router;
