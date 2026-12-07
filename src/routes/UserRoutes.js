const multer = require('multer');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { protect } = require('../middleware/ApiAuthMiddleware');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const userController = require('../controllers/UserController');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 50 },
}).single('picture');

function picture(req, res, next) {
    upload(req, res, (err) => {
        if (!err) return next();
        if (!(err instanceof multer.MulterError)) return next(err);
        sendMgoNotificationHeaders(res, req.user.store_id);
        return res.json({
            success: false,
            message: [
                err.code === 'LIMIT_FILE_SIZE'
                    ? 'Ukuran gambar maksimal 2 MB.'
                    : 'File upload tidak valid.',
            ],
            data: [],
        });
    });
}

module.exports = {
    users: { method: 'GET', middlewares: [protect], handler: userController.index },
    update_user: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, picture],
        handler: userController.update,
    },
    get_initial: { method: 'GET', middlewares: [protect], handler: userController.getInitial },
};
