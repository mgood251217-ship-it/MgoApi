const multer = require('multer');
const { protect } = require('../middleware/AuthMiddleware');
const controller = require('../controllers/UserController');
const upload = multer();
module.exports = {
  create_help: { method: 'POST', middlewares: [protect, upload.none()], handler: controller.createHelp },
  helps: { method: 'GET', middlewares: [protect], handler: controller.getHelps },
  update_help_status: { method: 'POST', middlewares: [protect, upload.none()], handler: controller.updateHelpStatus },
};
