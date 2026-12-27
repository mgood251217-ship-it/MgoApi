const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const controller = require('../controllers/FinanceController');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 2 * 1024 * 1024,
        files: 1,
        fields: 50,
    },
}).single('picture');
const none = multer().none();

function picture(req, res, next) {
    upload(req, res, (error) => {
        if (!error) return next();
        if (!(error instanceof multer.MulterError)) return next(error);
        try {
            sendMgoNotificationHeaders(res, req.user.store_id);
        } catch {}
        return res.json({
            success: false,
            message:
                error.code === 'LIMIT_FILE_SIZE'
                    ? 'Ukuran gambar maksimal 2 MB.'
                    : 'Gagal mengupload gambar. Silakan pilih file yang valid.',
            data: [],
        });
    });
}

const legacyActions = {
    finance: {
        method: 'GET',
        middlewares: [protect, isAdminOrManager],
        handler: controller.finance,
    },
    expenditure_categories: {
        method: 'GET',
        middlewares: [protect, isAdminOrManager],
        handler: controller.expenditureCategories,
    },
    create_income: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, none],
        handler: controller.createIncome,
    },
    create_expenditure: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, picture],
        handler: controller.createExpenditure,
    },
    create_tf: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, picture],
        handler: controller.createTf,
    },
    delete_tf: {
        method: 'POST',
        middlewares: [protect, none],
        handler: controller.deleteTf,
    },
    sync_finance: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, none],
        handler: controller.syncFinanceInterval,
    },
};

const router = asyncRouter(express.Router());
router.get('/finance', ...legacyActions.finance.middlewares, legacyActions.finance.handler);
router.get(
    '/finance/expenditure-categories',
    ...legacyActions.expenditure_categories.middlewares,
    legacyActions.expenditure_categories.handler
);
router.post(
    '/income',
    ...legacyActions.create_income.middlewares,
    legacyActions.create_income.handler
);
router.post(
    '/expenditures',
    ...legacyActions.create_expenditure.middlewares,
    legacyActions.create_expenditure.handler
);
router.post('/transfers', ...legacyActions.create_tf.middlewares, legacyActions.create_tf.handler);
router.delete(
    '/transfers/:id',
    ...legacyActions.delete_tf.middlewares,
    bindParams({ 'body': { 'id': 'transfer_id' } }),
    legacyActions.delete_tf.handler
);
router.post(
    '/finance/sync',
    ...legacyActions.sync_finance.middlewares,
    legacyActions.sync_finance.handler
);
router.legacyActions = legacyActions;
module.exports = router;
