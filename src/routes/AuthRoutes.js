const { protect } = require('../middleware/ApiAuthMiddleware');
const authController = require('../controllers/AuthController');

module.exports = {
    desktop_login: {
        method: 'POST',
        middlewares: [],
        handler: authController.desktopLogin,
    },
    login: { method: 'POST', middlewares: [], handler: authController.login },
    logout: { method: 'POST', middlewares: [protect], handler: authController.logout },
    session: { method: 'GET', middlewares: [protect], handler: authController.session },
    test_connection: { method: 'GET', middlewares: [], handler: authController.testConnection },
};
