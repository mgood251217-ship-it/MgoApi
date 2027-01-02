const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/PaymentController');

const upload = multer();

const router = asyncRouter(express.Router());
router.post('/payments', protect, upload.none(), controller.create);
router.get(
    '/orders/:id/payments',
    protect,
    bindParams({ 'query': { 'id': 'order_id' } }),
    controller.orderPayment
);
module.exports = router;
