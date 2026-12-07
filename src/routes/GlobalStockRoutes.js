const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/GlobalStockController');

const form = require('multer')().none();
module.exports = Object.fromEntries(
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
