const UserRequest = require('../requests/UserRequest');
const path = require('path');
const fs = require('fs/promises');
const db = require('../config/db');
const Schema = require('../models/Schema');

const { compressImage } = require('../utils/imageHelpers');
const {
    effectiveProductionSections,
    requestedProductionSections,
} = require('../utils/userProduction');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const BusinessError = require('../utils/BusinessError');
const env = require('../config/env');
const userModel = require('../models/User');
const { success: sendSuccess, error: sendError } = require('../utils/response');

const uploadDir = path.join(env.uploadPath, 'image/user');

function respond(req, res, ok, message = 'Success', data = []) {
    sendMgoNotificationHeaders(res, req.user.store_id);
    return ok ? sendSuccess(res, data, message) : sendError(res, message, 200, data);
}

const endpoint = (handler) => async (req, res) => {
    try {
        return await handler(req, res, Schema);
    } catch (e) {
        if (!e.business) throw e;
        return respond(req, res, false, e.message);
    }
};

// Hanya nama file milik user yang sama boleh dihapus; old_picture bukan path terpercaya.
function photoPath(filename) {
    return typeof filename === 'string' &&
        filename &&
        filename !== 'default.png' &&
        !filename.includes('\\') &&
        path.basename(filename) === filename
        ? path.join(uploadDir, filename)
        : null;
}

async function removePhoto(filename) {
    const file = photoPath(filename);
    if (file)
        await fs.unlink(file).catch((e) => {
            if (e.code !== 'ENOENT') console.error('User photo cleanup:', e.code);
        });
}

const UserController = {
    async index(req, res, next) {
        return endpoint(async (req, res, schema) => {
            const rows = await userModel.getUsersByStoreId(req.user.store_id, schema);
            return respond(
                req,
                res,
                true,
                'Success',
                rows.map((user) => ({
                    ...user,
                    production_sections:
                        user.production_sections === null
                            ? null
                            : effectiveProductionSections(user.production_sections, user.role),
                    picture_link:
                        env.uploadUrl +
                        '/image/user/' +
                        (user.picture == null || user.picture === ''
                            ? 'default.png'
                            : user.picture),
                }))
            );
        })(req, res, next);
    },
    async update(req, res, next) {
        return endpoint(async (req, res, schema) => {
            const data = UserRequest.validate(req);
            const previous = await userModel.getProductionSettings(data.id, data.store_id, schema);
            if (!previous) throw new BusinessError('User tidak ditemukan pada toko ini.');
            data.production_sections = requestedProductionSections(
                req.body,
                data.role,
                previous.production_sections,
                await userModel.hasProductionSections(schema)
            );
            UserRequest.password(data);
            data.picture = previous.picture;
            const errors = [];
            let uploaded,
                saved = false;
            try {
                if (req.file) {
                    try {
                        uploaded = await compressImage(req.file, uploadDir);
                        data.picture = uploaded;
                    } catch (e) {
                        if (!e.business) console.error('User upload:', e);
                        errors.push(
                            e.business ? e.message : 'Gagal mengupload gambar. Silakan coba lagi.'
                        );
                    }
                }
                if (await userModel.checkDuplicateUser(data))
                    errors.push('Username sudah digunakan oleh user lain.');
                if (errors.length) return respond(req, res, false, errors);
                if (!(await userModel.updateUser(data, schema)))
                    throw new BusinessError('Gagal memperbarui user.');
                saved = true;
                if (uploaded && req.body.old_picture === previous.picture)
                    await removePhoto(previous.picture);
                updateStoreCache(data.store_id, 'users');
                return respond(req, res, true, 'User berhasil diperbarui.');
            } finally {
                if (uploaded && !saved) await removePhoto(uploaded);
            }
        })(req, res, next);
    },
    async getInitial(req, res, next) {
        return endpoint(async (req, res) =>
            respond(
                req,
                res,
                true,
                'Berhasil mengambil Initial',
                await userModel.getUsersInitial(req.user.store_id)
            )
        )(req, res, next);
    },
};

module.exports = UserController;
