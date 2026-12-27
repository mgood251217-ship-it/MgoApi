const LocationRequest = require('../requests/LocationRequest');
const pool = require('../config/db');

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

const LocationController = {
    async index(req, res) {
        const locations = await Location.getAllLocation();
        headers(req, res);
        return success(res, locations);
    },
    async setLocation(req, res) {
        const data = LocationRequest.input(req);
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            // Satu cabang dikunci agar dua penyimpanan pertama tidak membuat baris ganda.
            const [[store]] = await connection.query(
                'SELECT store_id FROM stores WHERE store_id=? FOR UPDATE',
                [data.store_id]
            );
            if (!store) throw Error('Cabang tidak tersedia.');
            if (await Location.checkLocation(data.store_id, connection))
                await Location.updateLocation(data, connection);
            else await Location.createLocation(data, connection);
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
    },
};

module.exports = LocationController;
