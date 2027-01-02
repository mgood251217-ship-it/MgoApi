const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/HelpController');

const router = asyncRouter(express.Router());
router.get('/helps', protect, controller.index);
router.post('/helps', protect, controller.picture, controller.create);
module.exports = router;
