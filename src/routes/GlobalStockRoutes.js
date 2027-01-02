const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/GlobalStockController');

const form = require('multer')().none();

const router = asyncRouter(express.Router());
router.get('/global-stocks', protect, controller.index);
router.get('/global-stocks/stores', protect, controller.getAvailableStores);
router.get('/global-stocks/other-stores', protect, controller.getOtherStoresStocks);
router.get('/global-stocks/deliveries', protect, controller.getDeliveries);
router.get('/global-stocks/categories', protect, controller.getCategories);
router.get('/global-stocks/grouped', protect, controller.getGroupedStocks);
router.get(
    '/stores/:id/global-stocks',
    protect,
    bindParams({ 'query': { 'id': 'store_id' } }),
    controller.getStockByStoreId
);
router.post('/global-stocks/deliveries', protect, form, controller.sendStock);
router.put('/global-stocks/daily', protect, form, controller.updateDailyStock);
module.exports = router;
