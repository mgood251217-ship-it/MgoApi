const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/HelpController');

const legacyActions = {
    create_help: {
        method: 'POST',
        middlewares: [protect, controller.picture],
        handler: controller.create,
    },
    helps: {
        method: 'GET',
        middlewares: [protect],
        handler: controller.index,
    },
};

const router = asyncRouter(express.Router());
router.get('/helps', ...legacyActions.helps.middlewares, legacyActions.helps.handler);
router.post('/helps', ...legacyActions.create_help.middlewares, legacyActions.create_help.handler);
router.legacyActions = legacyActions;
module.exports = router;
