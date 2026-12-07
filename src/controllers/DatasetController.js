const asyncHandler = require('../middleware/asyncHandler');
const { success } = require('../utils/response');
const { getStoreDataset, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');

const checkUpdateDataset = asyncHandler(async (req, res) => {
    const data = await getStoreDataset(req.user.store_id);
    sendMgoNotificationHeaders(res, req.user.store_id, data);
    return success(res, data, 'success');
});
module.exports = { checkUpdateDataset };
