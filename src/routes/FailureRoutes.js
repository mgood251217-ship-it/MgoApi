const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/FailureController');

const form = require('multer')().none();
module.exports = {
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
