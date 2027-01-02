const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const locationController = require('../controllers/LocationController');

const upload = multer();

const router = asyncRouter(express.Router());
router.get('/locations', protect, locationController.index);
router.put('/locations', protect, isAdminOrManager, upload.none(), locationController.setLocation);
module.exports = router;
