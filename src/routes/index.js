const express = require('express');
const { error } = require('../utils/response');
const authActions = require('./AuthRoutes');
const userActions = require('./UserRoutes');
const helpActions = require('./HelpRoutes');
const tutorialActions = require('./TutorialRoutes');
const settingActions = require('./SettingRoutes');
const datasetActions = require('./DatasetRoutes');
const productActions = require('./ProductRoutes');
const financeActions = require('./FinanceRoutes');
const paymentActions = require('./PaymentRoutes');
const storeActions = require('./StoreRoutes');
const machineTroubleActions = require('./MachineTroubleRoutes');
const orderActions = require('./OrderRoutes');
const reportActions = require('./ReportRoutes');
const locationActions = require('./LocationRoutes');
const meterActions = require('./MeterRoutes');
const failureActions = require('./FailureRoutes');
const stockActions = require('./GlobalStockRoutes');
const notificationActions = require('./NotificationRoutes');

const actions = {
    ...require('./MaklunFileRoutes'),
    ...authActions,
    ...userActions,
    ...helpActions,
    ...tutorialActions,
    ...settingActions,
    ...datasetActions,
    ...productActions,
    ...financeActions,
    ...paymentActions,
    ...storeActions,
    ...machineTroubleActions,
    ...orderActions,
    ...reportActions,
    ...locationActions,
    ...meterActions,
    ...failureActions,
    ...stockActions,
    ...notificationActions,
};

// Express menghentikan alur ketika middleware mengirim respons (misalnya 401).
const handlers = new Map(
    Object.entries(actions).map(([action, route]) => [
        action,
        express.Router().all('/', ...route.middlewares, route.handler),
    ])
);

const router = express.Router();
router.get('/products', ...productActions.products.middlewares, productActions.products.handler);

router.all('/', (req, res, next) => {
    const action = req.query.action;
    const route =
        typeof action === 'string' && Object.hasOwn(actions, action) ? actions[action] : null;

    if (!route) {
        return error(res, `Action tidak ditemukan: ${action}`, 404);
    }

    if (req.method !== route.method) {
        return error(res, `Method ${req.method} tidak diizinkan untuk action ${action}`, 405);
    }

    return handlers.get(action)(req, res, next);
});

module.exports = router;
