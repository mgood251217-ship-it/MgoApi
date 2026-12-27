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

const legacyActions = {
    machine_troubles: { method: 'GET', middlewares: [protect], handler: controller.index },
    create_machine_trouble: {
        method: 'POST',
        middlewares: [protect, form],
        handler: controller.create,
    },
    update_machine_trouble: {
        method: 'POST',
        middlewares: [protect, form],
        handler: controller.update,
    },
    delete_machine_trouble: {
        method: 'POST',
        middlewares: [protect, require('multer')().none()],
        handler: controller.remove,
    },
    delete_machine_trouble_photo: {
        method: 'POST',
        middlewares: [protect, require('multer')().none()],
        handler: controller.removePhoto,
    },
};

const router = asyncRouter(express.Router());
router.get(
    '/machine-troubles',
    ...legacyActions.machine_troubles.middlewares,
    legacyActions.machine_troubles.handler
);
router.post(
    '/machine-troubles',
    ...legacyActions.create_machine_trouble.middlewares,
    legacyActions.create_machine_trouble.handler
);
router.put(
    '/machine-troubles/:id',
    ...legacyActions.update_machine_trouble.middlewares,
    bindParams({ 'body': { 'id': 'trouble_id' } }),
    legacyActions.update_machine_trouble.handler
);
router.delete(
    '/machine-troubles/:id',
    ...legacyActions.delete_machine_trouble.middlewares,
    bindParams({ 'body': { 'id': 'trouble_id' } }),
    legacyActions.delete_machine_trouble.handler
);
router.delete(
    '/machine-troubles/:id/photos/:photoId',
    ...legacyActions.delete_machine_trouble_photo.middlewares,
    bindParams({ 'body': { 'id': 'trouble_id', 'photoId': 'photo_id' } }),
    legacyActions.delete_machine_trouble_photo.handler
);
router.legacyActions = legacyActions;
module.exports = router;
