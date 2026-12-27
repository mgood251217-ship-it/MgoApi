const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/PaymentController');

const upload = multer();
const legacyActions = {
    create_payment: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: controller.create,
    },
    order_payment: { method: 'GET', middlewares: [protect], handler: controller.orderPayment },
};

const router = asyncRouter(express.Router());
router.post(
    '/payments',
    ...legacyActions.create_payment.middlewares,
    legacyActions.create_payment.handler
);
router.get(
    '/orders/:id/payments',
    ...legacyActions.order_payment.middlewares,
    bindParams({ 'query': { 'id': 'order_id' } }),
    legacyActions.order_payment.handler
);
router.legacyActions = legacyActions;
module.exports = router;
