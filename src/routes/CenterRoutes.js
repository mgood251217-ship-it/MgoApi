const router = require('express').Router({ caseSensitive: true });
const { protect, all } = require('../middleware/CenterAuthMiddleware');
const auth = require('../controllers/center/AuthController');
const access = require('../controllers/center/AdministratorAccessController');
const dashboard = require('../controllers/center/DashboardController');
const activity = require('../controllers/center/LoginActivityController');
const help = require('../controllers/center/HelpdeskController');

router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.body ??= {};
    next();
});
router.post('/auth/login', auth.login);
router.use(protect);
router.get('/auth/session', auth.session);
router.post('/auth/logout', auth.logout);
router.get('/permissions', access.current);
router.get('/administrator-access', all, access.index);
router.post('/administrator-access', all, access.save);
router.get('/dashboard', dashboard.index);
router.get('/login-activity', all, activity.index);
router.get('/helpdesk', help.index);
router.post('/helpdesk/:id/answer', help.answer);
router.post('/helpdesk/:id/status', help.status);
router.use(require('./CenterManagementRoutes'));
router.use(require('./CenterCatalogRoutes'));
router.use(require('./CenterGlobalProductRoutes'));
module.exports = router;
