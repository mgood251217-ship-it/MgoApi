const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/SettingController');

const upload = multer();
module.exports = {
    theme: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: controller.changeTheme,
    },
    app_version: { method: 'GET', middlewares: [], handler: controller.appVersion },
};
