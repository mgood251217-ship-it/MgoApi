const pool = require('../config/db');
const asyncHandler = require('../middleware/asyncHandler');
const { success } = require('../utils/response');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const Location = require('../models/Location');

function headers(req, res) {
    try {
        sendMgoNotificationHeaders(res, req.user.store_id);
    } catch (error) {
        console.error('Location headers:', error.code || error.name);
    }
}

const index = asyncHandler(async (req, res) => {
    const locations = await Location.getAllLocation();
    headers(req, res);
    return success(res, locations);
});
const setLocation = asyncHandler(async (req, res) => {
    const data = {
        store_id: req.user.store_id,
        latitude: req.body.latitude ?? null,
        longitude: req.body.longitude ?? null,
    };
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        // Satu cabang dikunci agar dua penyimpanan pertama tidak membuat baris ganda.
        const [[store]] = await connection.query(
            'SELECT store_id FROM stores WHERE store_id=? FOR UPDATE',
            [data.store_id]
        );
        if (!store) throw Error('Cabang tidak tersedia.');
        const model = Location.forConnection(connection);
        if (await model.checkLocation(data.store_id)) await model.updateLocation(data);
        else await model.createLocation(data);
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
    let message = 'Lokasi berhasil diperbarui.';
    try {
        updateStoreCache(data.store_id, 'locations');
    } catch (error) {
        console.error('Location cache:', error.code || error.name);
        message = 'Lokasi sudah diperbarui, tetapi cache belum diperbarui. Muat ulang data.';
    }
    headers(req, res);
    return success(res, [], message);
});
module.exports = { index, setLocation };
