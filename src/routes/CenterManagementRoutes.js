const asyncRouter = require('./asyncRouter');
const router = asyncRouter(require('express').Router({ mergeParams: true }));
const { store, permit } = require('../middleware/CenterPermissionMiddleware');
const users = require('../controllers/center/UserController');
const stores = require('../controllers/center/StoreController');
const orders = require('../controllers/center/OrderController');
const payments = require('../controllers/center/PaymentController');
const finance = require('../controllers/center/FinanceController');
const multer = require('multer');
const form = multer({
    limits: { fields: 40, fieldSize: 64 * 1024, parts: 42, files: 1, fileSize: 2 * 1024 * 1024 },
});

router.get('/users', users.index);
router.post('/users', form.single('picture'), users.create);
router.post('/users/migrate', permit('migrate_user'), users.migrate);
router.post('/users/:id/update', form.single('picture'), users.update);
router.post('/users/:id/delete', users.delete);
router.put('/users/:id', form.single('picture'), users.update);
router.delete('/users/:id', users.delete);
router.post('/users/:id/restore', users.restore);
router.post('/users/:id/move', users.move);
router.get('/stores', stores.index);
router.get('/stores/options', stores.options);
router.get('/context', stores.context);
router.post('/stores', permit('add_store'), form.single('logo'), stores.create);
router.post('/stores/copy-catalog', permit('copy_store_catalog'), stores.copy);
router.post('/stores/:storeId/update', store, permit('edit_store'), stores.update);
router.put('/stores/:storeId', store, permit('edit_store'), form.single('logo'), stores.update);
router.post('/stores/:storeId/desktop-login', store, permit('set_session'), stores.desktop);
router.post(
    '/stores/:storeId/users/:id/desktop-login',
    store,
    permit('set_user_session'),
    stores.desktopUser
);
router.get('/orders', orders.index);
router.get('/payments', payments.index);
router.get('/finance', finance.index);
router.use('/stores/:storeId', store, require('./CenterStoreManagementRoutes'));
module.exports = router;
