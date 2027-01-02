const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const router = asyncRouter(express.Router());
router.get('/tutorials', require('../controllers/TutorialController').tutorials);
module.exports = router;
