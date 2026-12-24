const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/MachineTroubleController');

const photos = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 10, fields: 10, parts: 20 },
});
const form = photos.array('photos', 10);

module.exports = {
    machine_troubles: { method: 'GET', middlewares: [protect], handler: controller.index },
    create_machine_trouble: { method: 'POST', middlewares: [protect, form], handler: controller.create },
    update_machine_trouble: { method: 'POST', middlewares: [protect, form], handler: controller.update },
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
