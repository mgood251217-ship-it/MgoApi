const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const legacyActions = {
    tutorials: {
        method: 'GET',
        middlewares: [],
        handler: require('../controllers/TutorialController').tutorials,
    },
};

const router = asyncRouter(express.Router());
router.get('/tutorials', ...legacyActions.tutorials.middlewares, legacyActions.tutorials.handler);
router.legacyActions = legacyActions;
module.exports = router;
