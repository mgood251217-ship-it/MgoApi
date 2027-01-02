const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const controller = require('../controllers/SettingController');

const upload = multer();

const router = asyncRouter(express.Router());
router.put('/settings/theme', protect, upload.none(), controller.changeTheme);
module.exports = router;
