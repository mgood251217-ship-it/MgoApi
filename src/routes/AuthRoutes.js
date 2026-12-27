const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const authController = require('../controllers/AuthController');

const legacyActions = {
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

const router = asyncRouter(express.Router());
router.post(
    '/auth/desktop-login',
    ...legacyActions.desktop_login.middlewares,
    legacyActions.desktop_login.handler
);
router.post('/auth/login', ...legacyActions.login.middlewares, legacyActions.login.handler);
router.post('/auth/logout', ...legacyActions.logout.middlewares, legacyActions.logout.handler);
router.get('/auth/session', ...legacyActions.session.middlewares, legacyActions.session.handler);
router.get(
    '/health',
    ...legacyActions.test_connection.middlewares,
    legacyActions.test_connection.handler
);
router.legacyActions = legacyActions;
module.exports = router;
