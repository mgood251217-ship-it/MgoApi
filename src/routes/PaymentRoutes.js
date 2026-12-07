const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/PaymentController');

const upload = multer();
module.exports = {
    create_payment: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: controller.create,
    },
    order_payment: { method: 'GET', middlewares: [protect], handler: controller.orderPayment },
};
