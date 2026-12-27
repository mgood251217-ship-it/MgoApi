const asyncRouter = require('./asyncRouter');
const router = asyncRouter(require('express').Router());
const { store } = require('../middleware/CenterPermissionMiddleware');
const production = require('../controllers/center/ProductionController');
const analysis = require('../controllers/center/AnalysisController');
const tutorial = require('../controllers/center/TutorialController');
const branch = require('../controllers/center/BranchCheckController');
const checklist = require('../controllers/center/ChecklistMasterController');
const multer = require('multer');
const photo = multer({ limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5, parts: 6 } });
const media = require('../middleware/CenterTutorialUpload');
router.get('/production', production.index);
router.get('/analysis', analysis.index);
router.get('/analysis/receivables', analysis.receivables);
router.get('/tutorials', tutorial.index);
router.get('/tutorials/:id', tutorial.find);
router.post('/tutorials', media, tutorial.create);
router.post('/tutorials/:id/update', media, tutorial.update);
router.post('/tutorials/:id/delete', tutorial.delete);
router.put('/tutorials/:id', media, tutorial.update);
router.delete('/tutorials/:id', tutorial.delete);
router.get('/branch-checks', branch.index);
router.post('/stores/:storeId/branch-checks', store, branch.save);
router.post(
    '/stores/:storeId/branch-checks/photos',
    store,
    photo.single('photo'),
    branch.uploadPhoto
);
router.post('/stores/:storeId/branch-checks/photos/:id/delete', store, branch.deletePhoto);
router.delete('/stores/:storeId/branch-checks/photos/:id', store, branch.deletePhoto);
router.get('/checklist-master', checklist.index);
router.post('/checklist-master/visibility', checklist.visibility);
router.put('/checklist-master/visibility', checklist.visibility);
router.post('/checklist-master/:type', checklist.save);
router.post('/checklist-master/:type/:id/update', checklist.save);
router.post('/checklist-master/:type/:id/delete', checklist.delete);
router.put('/checklist-master/:type/:id', checklist.save);
router.delete('/checklist-master/:type/:id', checklist.delete);
module.exports = router;
