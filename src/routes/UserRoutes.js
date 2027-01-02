const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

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

const router = asyncRouter(express.Router());
router.get('/users', protect, userController.index);
router.put('/users/me', protect, picture, userController.updateSelf);
router.put(
    '/users/:id',
    protect,
    isAdminOrManager,
    picture,
    bindParams({ 'body': { 'id': 'user_id' } }),
    userController.update
);
router.get('/users/initials', protect, userController.getInitial);
module.exports = router;
