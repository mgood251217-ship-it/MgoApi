const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { error } = require('../utils/response');
const routeModules = [
    require('./AuthRoutes'),
    require('./UserRoutes'),
    require('./HelpRoutes'),
    require('./AppVersionRoutes'),
    require('./TutorialRoutes'),
    require('./SettingRoutes'),
    require('./DatasetRoutes'),
    require('./ProductRoutes'),
    require('./FinanceRoutes'),
    require('./PaymentRoutes'),
    require('./StoreRoutes'),
    require('./MachineTroubleRoutes'),
    require('./OrderRoutes'),
    require('./ReportRoutes'),
    require('./LocationRoutes'),
    require('./MeterRoutes'),
    require('./FailureRoutes'),
    require('./GlobalStockRoutes'),
    require('./NotificationRoutes'),
    require('./MaklunFileRoutes'),
];

const legacyActions = Object.assign({}, ...routeModules.map((router) => router.legacyActions));

// Express menghentikan alur ketika middleware mengirim respons (misalnya 401).
const handlers = new Map(
    Object.entries(legacyActions).map(([action, route]) => [
        action,
        express.Router().all('/', ...route.middlewares, asyncHandler(route.handler)),
    ])
);

const router = express.Router();
for (const routeModule of routeModules) router.use(routeModule);

router.all('/', (req, res, next) => {
    const action = req.query.action;
    const route =
        typeof action === 'string' && Object.hasOwn(legacyActions, action)
            ? legacyActions[action]
            : null;

    if (!route) {
        return error(res, `Action tidak ditemukan: ${action}`, 404);
    }

    if (req.method !== route.method) {
        return error(res, `Method ${req.method} tidak diizinkan untuk action ${action}`, 405);
    }

    return handlers.get(action)(req, res, next);
});

module.exports = router;
