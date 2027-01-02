const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { protect } = require('../middleware/ApiAuthMiddleware');
const storeController = require('../controllers/StoreController');

const upload = multer();

const router = asyncRouter(express.Router());
router.get('/store', protect, storeController.store);
router.get('/stores/logo', storeController.storeLogo);
router.get('/stores/names', protect, storeController.storeName);
router.get('/machines', protect, storeController.machines);
router.post('/machines', protect, isAdminOrManager, upload.none(), storeController.createMachine);
router.put(
    '/machines/:id',
    protect,
    isAdminOrManager,
    upload.none(),
    bindParams({ 'body': { 'id': 'machine_id' } }),
    storeController.updateMachine
);
router.delete(
    '/machines/:id',
    protect,
    isAdminOrManager,
    upload.none(),
    bindParams({ 'body': { 'id': 'machine_id' } }),
    storeController.deleteMachine
);
module.exports = router;
