const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { error } = require('../utils/response');
const resourceRoutes = require('./ResourceRoutes');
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
        express.Router().all('/', ...route.middlewares, asyncHandler(route.handler)),
    ])
);

const router = express.Router();
const bindParams = (route) => (req, res, next) => {
    for (const [param, key] of Object.entries(route.body || {})) {
        req.body = { ...(req.body || {}), [key]: req.params[param] };
    }
    for (const [param, key] of Object.entries(route.query || {})) {
        req.query = { ...(req.query || {}), [key]: req.params[param] };
    }
    return next();
};

const registeredResourceRoutes = new Set();
for (const route of resourceRoutes) {
    const action = actions[route.action];
    if (!action) throw new Error(`Route resource tidak punya action lama: ${route.action}`);
    const key = `${route.method.toUpperCase()} ${route.path}`;
    if (registeredResourceRoutes.has(key)) throw new Error(`Route resource duplikat: ${key}`);
    registeredResourceRoutes.add(key);
    router[route.method](
        route.path,
        ...action.middlewares,
        bindParams(route),
        asyncHandler(action.handler)
    );
}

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
