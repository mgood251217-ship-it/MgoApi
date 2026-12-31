const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const reportController = require('../controllers/ReportController');

const mw = [protect, isAdminOrManager];
const legacyActions = {
    report: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.index,
    },
    transactions_detail: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.transactionsDetail,
    },
    all_detail_order: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.allDetailOrderByIntervalDate,
    },
    piutang: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.piutang,
    },
    transactions_capture: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.transactionsCapture,
    },
    transactions_daily: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.transactionsDaily,
    },
    transactions_monthly: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.transactionsMonthly,
    },
    transactions_settlement: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.transactionsSettlement,
    },
    order_analysis: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.orderAnalysis,
    },
    omset_item: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.omsetItem,
    },
    product_used: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.productUsed,
    },
    statistics: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.statistics,
    },
    order_archive: {
        method: 'GET',
        middlewares: mw,
        handler: reportController.orderArchive,
    },
    maklun: {
        method: 'GET',
        middlewares: [protect],
        handler: reportController.maklun,
    },
};

const router = asyncRouter(express.Router());
router.get('/reports', ...legacyActions.report.middlewares, legacyActions.report.handler);
router.get(
    '/reports/transactions',
    ...legacyActions.transactions_detail.middlewares,
    legacyActions.transactions_detail.handler
);
router.get(
    '/reports/orders/detail',
    ...legacyActions.all_detail_order.middlewares,
    legacyActions.all_detail_order.handler
);
router.get(
    '/reports/receivables',
    ...legacyActions.piutang.middlewares,
    legacyActions.piutang.handler
);
router.get(
    '/reports/transactions/capture',
    ...legacyActions.transactions_capture.middlewares,
    legacyActions.transactions_capture.handler
);
router.get(
    '/reports/transactions/daily',
    ...legacyActions.transactions_daily.middlewares,
    legacyActions.transactions_daily.handler
);
router.get(
    '/reports/transactions/monthly',
    ...legacyActions.transactions_monthly.middlewares,
    legacyActions.transactions_monthly.handler
);
router.get(
    '/reports/transactions/settlement',
    ...legacyActions.transactions_settlement.middlewares,
    legacyActions.transactions_settlement.handler
);
router.get(
    '/reports/orders/analysis',
    ...legacyActions.order_analysis.middlewares,
    legacyActions.order_analysis.handler
);
router.get(
    '/reports/orders/revenue',
    ...legacyActions.omset_item.middlewares,
    legacyActions.omset_item.handler
);
router.get(
    '/reports/products/used',
    ...legacyActions.product_used.middlewares,
    legacyActions.product_used.handler
);
router.get(
    '/reports/statistics',
    ...legacyActions.statistics.middlewares,
    legacyActions.statistics.handler
);
router.get(
    '/reports/orders/archive',
    ...legacyActions.order_archive.middlewares,
    legacyActions.order_archive.handler
);
router.get('/reports/maklun', ...legacyActions.maklun.middlewares, legacyActions.maklun.handler);
router.legacyActions = legacyActions;
module.exports = router;
