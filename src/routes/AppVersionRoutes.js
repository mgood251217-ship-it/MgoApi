const express = require('express');
const asyncRouter = require('./asyncRouter');
const controller = require('../controllers/AppVersionController');

const router = asyncRouter(express.Router());
router.get('/app/version', controller.index);
router.get('/', (req, res, next) =>
    req.query.action === 'app_version' ? controller.index(req, res, next) : next()
);
module.exports = router;
