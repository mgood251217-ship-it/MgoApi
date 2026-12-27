const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/FailureController');

const form = require('multer')().none();
const legacyActions = {
    failure: {
        method: 'GET',
        middlewares: [protect],
        handler: controller.index,
    },
    failure_reasons: {
        method: 'GET',
        middlewares: [protect],
        handler: controller.reasons,
    },
    create_failure: {
        method: 'POST',
        middlewares: [protect, form],
        handler: controller.create,
    },
    update_failure_info: {
        method: 'POST',
        middlewares: [protect, form],
        handler: controller.updateInfo,
    },
    delete_failure: {
        method: 'POST',
        middlewares: [protect, form],
        handler: controller.delete,
    },
};

const router = asyncRouter(express.Router());
router.get('/failures', ...legacyActions.failure.middlewares, legacyActions.failure.handler);
router.get(
    '/failures/reasons',
    ...legacyActions.failure_reasons.middlewares,
    legacyActions.failure_reasons.handler
);
router.post(
    '/failures',
    ...legacyActions.create_failure.middlewares,
    legacyActions.create_failure.handler
);
router.put(
    '/failures/:id/info',
    ...legacyActions.update_failure_info.middlewares,
    bindParams({ 'body': { 'id': 'failure_id' } }),
    legacyActions.update_failure_info.handler
);
router.delete(
    '/failures/:id',
    ...legacyActions.delete_failure.middlewares,
    bindParams({ 'body': { 'id': 'failure_id' } }),
    legacyActions.delete_failure.handler
);
router.legacyActions = legacyActions;
module.exports = router;
