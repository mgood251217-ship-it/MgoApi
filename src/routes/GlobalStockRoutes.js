const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/GlobalStockController');

const form = require('multer')().none();
const legacyActions = Object.fromEntries(
    Object.entries({
        global_stock: 'index',
        get_store_global_stock: 'getAvailableStores',
        get_other_store_stock: 'getOtherStoresStocks',
        deliveries_global_stock: 'getDeliveries',
        categories_global_stock: 'getCategories',
        grouped_stock_global_stock: 'getGroupedStocks',
        global_stocks_by_store: 'getStockByStoreId',
        send_global_stock: 'sendStock',
        update_daily_global_stock: 'updateDailyStock',
    }).map(([action, method]) => [
        action,
        {
            method: ['sendStock', 'updateDailyStock'].includes(method) ? 'POST' : 'GET',
            middlewares: ['sendStock', 'updateDailyStock'].includes(method)
                ? [protect, form]
                : [protect],
            handler: controller[method],
        },
    ])
);

const router = asyncRouter(express.Router());
router.get(
    '/global-stocks',
    ...legacyActions.global_stock.middlewares,
    legacyActions.global_stock.handler
);
router.get(
    '/global-stocks/stores',
    ...legacyActions.get_store_global_stock.middlewares,
    legacyActions.get_store_global_stock.handler
);
router.get(
    '/global-stocks/other-stores',
    ...legacyActions.get_other_store_stock.middlewares,
    legacyActions.get_other_store_stock.handler
);
router.get(
    '/global-stocks/deliveries',
    ...legacyActions.deliveries_global_stock.middlewares,
    legacyActions.deliveries_global_stock.handler
);
router.get(
    '/global-stocks/categories',
    ...legacyActions.categories_global_stock.middlewares,
    legacyActions.categories_global_stock.handler
);
router.get(
    '/global-stocks/grouped',
    ...legacyActions.grouped_stock_global_stock.middlewares,
    legacyActions.grouped_stock_global_stock.handler
);
router.get(
    '/stores/:id/global-stocks',
    ...legacyActions.global_stocks_by_store.middlewares,
    bindParams({ 'query': { 'id': 'store_id' } }),
    legacyActions.global_stocks_by_store.handler
);
router.post(
    '/global-stocks/deliveries',
    ...legacyActions.send_global_stock.middlewares,
    legacyActions.send_global_stock.handler
);
router.put(
    '/global-stocks/daily',
    ...legacyActions.update_daily_global_stock.middlewares,
    legacyActions.update_daily_global_stock.handler
);
router.legacyActions = legacyActions;
module.exports = router;
