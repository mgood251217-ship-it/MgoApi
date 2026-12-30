const StoreRequest = require('../requests/StoreRequest');
const path = require('path');
const fs = require('fs/promises');
const { pipeline } = require('stream/promises');

const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const env = require('../config/env');
const BusinessError = require('../utils/BusinessError');
const Store = require('../models/Store');
const { success, error } = require('../utils/response');

const endpoint = (handler) => async (req, res) => {
    try {
        return await handler(req, res);
    } catch (e) {
        if (!e.business) throw e;
        if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
        return error(res, e.message, 200, []);
    }
};

// Tentukan MIME dari isi file, bukan ekstensi yang diberikan pengguna.
function logoMime(buffer) {
    const hex = buffer.subarray(0, 12).toString('hex');
    if (hex.startsWith('89504e470d0a1a0a')) return 'image/png';
    if (hex.startsWith('ffd8ff')) return 'image/jpeg';
    if (/^GIF8[79]a/.test(buffer.toString('ascii', 0, 6))) return 'image/gif';
    if (hex.startsWith('52494646') && buffer.toString('ascii', 8, 12) === 'WEBP')
        return 'image/webp';
    if (hex.startsWith('00000100')) return 'image/vnd.microsoft.icon';
    if (/^(?:\s|\uFEFF)*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(buffer.toString('utf8')))
        return 'image/svg+xml';
    return null;
}

const StoreController = {
    async store(req, res, next) {
        return endpoint(async (req, res) => {
            const store = await Store.getStoreById(req.user.store_id);
            sendMgoNotificationHeaders(res, req.user.store_id);
            return success(res, store, 'Berhasil mengambil data Store');
        })(req, res, next);
    },
    async createMachine(req, res, next) {
        return endpoint(async (req, res) => {
            if (!(await Store.createMachine(StoreRequest.machine(req)))) {
                sendMgoNotificationHeaders(res, req.user.store_id);
                return error(res, 'Gagal menyimpan data ke database', 500, []);
            }
            updateStoreCache(req.user.store_id, 'machines');
            sendMgoNotificationHeaders(res, req.user.store_id);
            return success(res, [], 'Mesin baru berhasil ditambahkan.');
        })(req, res, next);
    },
    async updateMachine(req, res, next) {
        return endpoint(async (req, res) => {
            const data = StoreRequest.updateMachine(req);
            if (!(await Store.updateMachine(data))) {
                sendMgoNotificationHeaders(res, req.user.store_id);
                return error(res, 'Gagal menyimpan data ke database', 500, []);
            }
            updateStoreCache(req.user.store_id, 'machines');
            sendMgoNotificationHeaders(res, req.user.store_id);
            return success(res, [], 'Mesin berhasil diperbaharui.');
        })(req, res, next);
    },
    async deleteMachine(req, res, next) {
        return endpoint(async (req, res) => {
            const id = StoreRequest.deleteMachine(req);
            if (await Store.machineHasTroubles(id, req.user.store_id))
                throw new BusinessError(
                    'Mesin tidak bisa dihapus karena masih memiliki riwayat trouble.'
                );
            if (!(await Store.deleteMachine(id, req.user.store_id))) {
                sendMgoNotificationHeaders(res, req.user.store_id);
                return error(res, 'Gagal menghapus mesin', 500, []);
            }
            updateStoreCache(req.user.store_id, 'machines');
            sendMgoNotificationHeaders(res, req.user.store_id);
            return success(res, [], 'Mesin berhasil dihapus.');
        })(req, res, next);
    },
    async machines(req, res, next) {
        return endpoint(async (req, res) => {
            const machines = await Store.getMachineByStoreId(req.user.store_id);
            sendMgoNotificationHeaders(res, req.user.store_id);
            return success(res, machines, 'Berhasil mengambil data mesin');
        })(req, res, next);
    },
    async storeName(req, res, next) {
        return endpoint(async (req, res) => {
            const stores = await Store.getStoreForMaklun(req.user.store_id);
            sendMgoNotificationHeaders(res, req.user.store_id);
            return success(res, stores, 'Berhasil mengambil data mesin');
        })(req, res, next);
    },
    async storeLogo(req, res, next) {
        return endpoint(async (req, res) => {
            const { filename, error: logoError, status } = StoreRequest.logo(req);
            if (logoError) {
                sendMgoNotificationHeaders(res, req.user.store_id);
                return error(res, logoError, status, []);
            }
            let file;
            try {
                const root = await fs.realpath(path.join(env.uploadPath, 'image/store'));
                const full = await fs.realpath(path.join(root, filename));
                const resolved = path.relative(root, full);
                if (
                    !resolved ||
                    resolved === '..' ||
                    resolved.startsWith('..' + path.sep) ||
                    path.isAbsolute(resolved)
                ) {
                    sendMgoNotificationHeaders(res, req.user.store_id);
                    return error(res, 'Logo not found', 404, []);
                }
                file = await fs.open(full, 'r');
                const info = await file.stat();
                if (!info.isFile()) {
                    sendMgoNotificationHeaders(res, req.user.store_id);
                    return error(res, 'Logo not found', 404, []);
                }
                const buffer = Buffer.alloc(512);
                const { bytesRead } = await file.read(buffer, 0, 512, 0);
                const mime = logoMime(buffer.subarray(0, bytesRead));
                if (!mime) {
                    sendMgoNotificationHeaders(res, req.user.store_id);
                    return error(res, 'Logo not found', 404, []);
                }
                res.set({
                    'Content-Type': mime,
                    'Content-Length': String(info.size),
                    'Cache-Control': 'public, max-age=86400',
                    'Access-Control-Allow-Origin': '*',
                });
                await pipeline(file.createReadStream({ start: 0 }), res);
            } catch (e) {
                if (res.headersSent) {
                    res.destroy(e);
                    return;
                }
                if (
                    ['ENOENT', 'ENOTDIR', 'EISDIR', 'EINVAL'].includes(e.code) ||
                    e instanceof TypeError
                ) {
                    sendMgoNotificationHeaders(res, req.user.store_id);
                    return error(res, 'Logo not found', 404, []);
                }
                throw e;
            } finally {
                if (file) await file.close();
            }
        })(req, res, next);
    },
};

module.exports = StoreController;
