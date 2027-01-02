const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const authController = require('../controllers/AuthController');

const router = asyncRouter(express.Router());
router.post('/auth/desktop-login', authController.desktopLogin);
router.post('/auth/login', authController.login);
router.post('/auth/logout', protect, authController.logout);
router.get('/auth/session', protect, authController.session);
router.get('/health', authController.testConnection);
router.get('/', (req, res, next) =>
    req.query.action === 'test_connection'
        ? authController.testConnection(req, res, next)
        : next()
);
module.exports = router;
