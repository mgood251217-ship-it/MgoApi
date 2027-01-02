const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/FailureController');

const form = require('multer')().none();

const router = asyncRouter(express.Router());
router.get('/failures', protect, controller.index);
router.get('/failures/me', protect, controller.myFailures);
router.get('/failures/reasons', protect, controller.reasons);
router.post('/failures', protect, form, controller.create);
router.put(
    '/failures/:id/info',
    protect,
    form,
    bindParams({ 'body': { 'id': 'failure_id' } }),
    controller.updateInfo
);
router.delete(
    '/failures/:id',
    protect,
    form,
    bindParams({ 'body': { 'id': 'failure_id' } }),
    controller.delete
);
module.exports = router;
