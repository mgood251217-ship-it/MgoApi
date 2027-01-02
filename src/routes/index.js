const express = require('express');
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

const router = express.Router();
for (const routeModule of routeModules) router.use(routeModule);

module.exports = router;
