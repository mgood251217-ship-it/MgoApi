const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/HelpController');

module.exports = {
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
