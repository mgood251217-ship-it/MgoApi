const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/MachineTroubleController');

const photos = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 10, fields: 10, parts: 20 },
});
const form = photos.array('photos', 10);

const router = asyncRouter(express.Router());
router.get('/machine-troubles', protect, controller.index);
router.post('/machine-troubles', protect, form, controller.create);
router.put(
    '/machine-troubles/:id',
    protect,
    form,
    bindParams({ 'body': { 'id': 'trouble_id' } }),
    controller.update
);
router.delete(
    '/machine-troubles/:id',
    protect,
    require('multer')().none(),
    bindParams({ 'body': { 'id': 'trouble_id' } }),
    controller.remove
);
router.delete(
    '/machine-troubles/:id/photos/:photoId',
    protect,
    require('multer')().none(),
    bindParams({ 'body': { 'id': 'trouble_id', 'photoId': 'photo_id' } }),
    controller.removePhoto
);
module.exports = router;
