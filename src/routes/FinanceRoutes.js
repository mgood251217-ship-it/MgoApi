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

module.exports = {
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
