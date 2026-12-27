const asyncRouter = require('./asyncRouter');
const router = asyncRouter(require('express').Router());
const { all } = require('../middleware/CenterAuthMiddleware');
const { store, permit } = require('../middleware/CenterPermissionMiddleware');
const stocks = require('../controllers/center/GlobalStockController');
const masters = require('../controllers/center/GlobalStockMasterController');
const migration = require('../controllers/center/GlobalStockMigrationController');
const activity = require('../controllers/center/ActivityController');
const maklun = require('../controllers/center/MaklunController');
const orders = require('../controllers/center/OrderController');
const masterCommand =
    (command, deleting = false) =>
    (req, res, next) => {
        req.body = {
            ...(req.body || {}),
            command,
            id: req.params.id,
            ...(deleting ? { delete: '1' } : {}),
        };
        next();
    };
router.get('/global-stocks', stocks.index);
router.get('/global-stock-masters', all, masters.index);
router.post('/global-stock-masters', all, masters.save);
router.put('/global-stock-masters/:id', all, masterCommand('item'), masters.save);
router.delete('/global-stock-masters/:id', all, masterCommand('delete'), masters.save);
router.put('/global-stock-master-categories/:id', all, masterCommand('category'), masters.save);
router.delete(
    '/global-stock-master-categories/:id',
    all,
    masterCommand('category', true),
    masters.save
);
router.get('/activities', all, activity.index);
router.get('/maklun', maklun.index);
router.post('/stores/:storeId/maklun', store, orders.maklun);
const branch = require('express').Router({ mergeParams: true });
branch.post('/categories', permit('add_global_stock_category'), stocks.createCategory);
branch.post('/categories/:id/update', permit('edit_global_stock_category'), stocks.updateCategory);
branch.put('/categories/:id', permit('edit_global_stock_category'), stocks.updateCategory);
branch.post(
    '/categories/:id/delete',
    permit('delete_global_stock_category'),
    stocks.deleteCategory
);
branch.delete('/categories/:id', permit('delete_global_stock_category'), stocks.deleteCategory);
branch.post('/items', permit('add_global_stock'), stocks.create);
branch.post('/items/:id/update', permit('edit_global_stock'), stocks.update);
branch.post('/items/:id/delete', permit('delete_global_stock'), stocks.delete);
branch.put('/items/:id', permit('edit_global_stock'), stocks.update);
branch.delete('/items/:id', permit('delete_global_stock'), stocks.delete);
branch.post('/migrate', permit('migrate_global_stock'), migration.migrate);
router.use('/stores/:storeId/global-stocks', store, branch);
module.exports = router;
