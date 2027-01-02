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

const router = asyncRouter(express.Router());
router.get('/finance', protect, isAdminOrManager, controller.finance);
router.get(
    '/finance/expenditure-categories',
    protect,
    isAdminOrManager,
    controller.expenditureCategories
);
router.post('/income', protect, isAdminOrManager, none, controller.createIncome);
router.post('/expenditures', protect, isAdminOrManager, picture, controller.createExpenditure);
router.post('/transfers', protect, isAdminOrManager, picture, controller.createTf);
router.delete(
    '/transfers/:id',
    protect,
    none,
    bindParams({ 'body': { 'id': 'transfer_id' } }),
    controller.deleteTf
);
router.post('/finance/sync', protect, isAdminOrManager, none, controller.syncFinanceInterval);
module.exports = router;
