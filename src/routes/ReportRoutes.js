const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const reportController = require('../controllers/ReportController');

const mw = [protect, isAdminOrManager];

const router = asyncRouter(express.Router());
router.get('/reports', ...mw, reportController.index);
router.get('/reports/transactions', ...mw, reportController.transactionsDetail);
router.get('/reports/orders/detail', ...mw, reportController.allDetailOrderByIntervalDate);
router.get('/reports/receivables', ...mw, reportController.piutang);
router.get('/reports/receivables/me', protect, reportController.myPiutang);
router.get('/reports/orders/unpicked/me', protect, reportController.myUnpickedOrders);
router.get('/reports/maklun/out/me', protect, reportController.myMaklunOut);
router.get('/reports/statistics/me', protect, reportController.myStatistics);
router.get('/reports/transactions/capture', ...mw, reportController.transactionsCapture);
router.get('/reports/transactions/daily', ...mw, reportController.transactionsDaily);
router.get('/reports/transactions/monthly', ...mw, reportController.transactionsMonthly);
router.get('/reports/transactions/settlement', ...mw, reportController.transactionsSettlement);
router.get('/reports/orders/analysis', ...mw, reportController.orderAnalysis);
router.get('/reports/orders/revenue', ...mw, reportController.omsetItem);
router.get('/reports/products/used', ...mw, reportController.productUsed);
router.get('/reports/statistics', ...mw, reportController.statistics);
router.get('/reports/orders/archive', ...mw, reportController.orderArchive);
router.get('/reports/maklun', protect, reportController.maklun);
module.exports = router;
