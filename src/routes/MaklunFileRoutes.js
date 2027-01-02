const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const files = require('../controllers/MaklunFileController');

const router = asyncRouter(express.Router());
router.get('/maklun/files', protect, files.list);
router.post('/maklun/files', protect, files.start);
router.put('/maklun/files/progress', protect, files.progress);
router.put('/maklun/files/complete', protect, files.complete);
router.delete('/maklun/files/:id', protect, bindParams({ 'body': { 'id': 'id' } }), files.remove);
router.get('/maklun/files/download', protect, files.download);
module.exports = router;
