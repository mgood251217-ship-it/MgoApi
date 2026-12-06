const multer = require('multer');
const pool = require('../config/db');
const Schema = require('../models/Schema');
const Controller = require('../controllers/NotificationController');
const {protect} = require('../middleware/ApiAuthMiddleware');
const asyncHandler = require('../middleware/asyncHandler');
const {sendMgoNotificationHeaders} = require('../utils/cacheHelpers');
const upload = multer();

const handle = method => asyncHandler(async (req,res) => {
  res.set('Cache-Control','no-store');
  const controller = new Controller(pool,new Schema(pool));
  try {
    const data = await controller[method](req.user.store_id,method === 'index' ? req.query : req.body);
    try { sendMgoNotificationHeaders(res,req.user.store_id); }
    catch (error) { console.error('Notification headers:',error.code || error.name); }
    return res.json({success:true,message:'Success',data});
  } catch (error) {
    if (!error.business) throw error;
    return res.status(error.status || 400).json({success:false,message:error.message,data:[]});
  }
});
module.exports = {
  notifications:{method:'GET',middlewares:[protect],handler:handle('index')},
  read_notification:{method:'POST',middlewares:[protect,upload.none()],handler:handle('read')}
};
