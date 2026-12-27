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
router.delete('/stores/:storeId/branch-checks/photos/:id', store, branch.deletePhoto);
router.get('/checklist-master', checklist.index);
router.put('/checklist-master/visibility', checklist.visibility);
router.post('/checklist-master/:type', checklist.save);
router.put('/checklist-master/:type/:id', checklist.save);
router.delete('/checklist-master/:type/:id', checklist.delete);
module.exports = router;
