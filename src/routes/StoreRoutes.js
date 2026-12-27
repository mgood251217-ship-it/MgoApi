const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { protect } = require('../middleware/ApiAuthMiddleware');
const storeController = require('../controllers/StoreController');

const upload = multer();

const legacyActions = {
    store_logo: { method: 'GET', middlewares: [], handler: storeController.storeLogo },
    store: { method: 'GET', middlewares: [protect], handler: storeController.store },
    machines: { method: 'GET', middlewares: [protect], handler: storeController.machines },
    create_machine: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: storeController.createMachine,
    },
    update_machine: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: storeController.updateMachine,
    },
    delete_machine: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: storeController.deleteMachine,
    },
    store_names: { method: 'GET', middlewares: [protect], handler: storeController.storeName },
};

const router = asyncRouter(express.Router());
router.get('/store', ...legacyActions.store.middlewares, legacyActions.store.handler);
router.get(
    '/stores/logo',
    ...legacyActions.store_logo.middlewares,
    legacyActions.store_logo.handler
);
router.get(
    '/stores/names',
    ...legacyActions.store_names.middlewares,
    legacyActions.store_names.handler
);
router.get('/machines', ...legacyActions.machines.middlewares, legacyActions.machines.handler);
router.post(
    '/machines',
    ...legacyActions.create_machine.middlewares,
    legacyActions.create_machine.handler
);
router.put(
    '/machines/:id',
    ...legacyActions.update_machine.middlewares,
    bindParams({ 'body': { 'id': 'machine_id' } }),
    legacyActions.update_machine.handler
);
router.delete(
    '/machines/:id',
    ...legacyActions.delete_machine.middlewares,
    bindParams({ 'body': { 'id': 'machine_id' } }),
    legacyActions.delete_machine.handler
);
router.legacyActions = legacyActions;
module.exports = router;
