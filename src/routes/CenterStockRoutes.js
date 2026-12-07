const router = require('express').Router();
const { all } = require('../middleware/CenterAuthMiddleware');
const { store, permit } = require('../middleware/CenterPermissionMiddleware');
const stocks = require('../controllers/center/GlobalStockController');
const masters = require('../controllers/center/GlobalStockMasterController');
const migration = require('../controllers/center/GlobalStockMigrationController');
const activity = require('../controllers/center/ActivityController');
const maklun = require('../controllers/center/MaklunController');
const orders = require('../controllers/center/OrderController');
const multer = require('multer');
const csv = multer({ limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5, parts: 6 } });
router.get('/global-stocks', stocks.index);
router.get('/global-stock-masters', all, masters.index);
router.post('/global-stock-masters', all, masters.save);
router.get('/activities', all, activity.index);
router.get('/maklun', maklun.index);
router.post('/stores/:storeId/maklun', store, orders.maklun);
const branch = require('express').Router({ mergeParams: true });
branch.post('/categories', permit('add_global_stock_category'), stocks.createCategory);
branch.post('/categories/:id/update', permit('edit_global_stock_category'), stocks.updateCategory);
branch.post(
    '/categories/:id/delete',
    permit('delete_global_stock_category'),
    stocks.deleteCategory
);
branch.post('/items', permit('add_global_stock'), stocks.create);
branch.post('/items/:id/update', permit('edit_global_stock'), stocks.update);
branch.post('/items/:id/delete', permit('delete_global_stock'), stocks.delete);
branch.post('/migrate', permit('migrate_global_stock'), migration.migrate);
branch.get('/export', permit('export_global_stock'), stocks.exportCsv);
branch.post('/import', permit('import_global_stock'), csv.single('csv_file'), stocks.importCsv);
router.use('/stores/:storeId/global-stocks', store, branch);
module.exports = router;
