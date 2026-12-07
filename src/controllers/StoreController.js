const path = require('path');
const fs = require('fs/promises');
const { pipeline } = require('stream/promises');
const asyncHandler = require('../middleware/asyncHandler');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const BusinessError = require('../utils/BusinessError');
const env = require('../config/env');
const storeModel = require('../models/Store');

function respond(req, res, ok, message, data = [], status = 200) {
    if (req.user) sendMgoNotificationHeaders(res, req.user.store_id);
    return res.status(status).json({ success: ok, message, data });
}

const endpoint = (handler) =>
    asyncHandler(async (req, res) => {
        try {
            return await handler(req, res);
        } catch (e) {
            if (!e.business) throw e;
            return respond(req, res, false, e.message);
        }
    });

function text(value = '') {
    if (!['string', 'number'].includes(typeof value))
        throw new BusinessError('Data mesin tidak valid.');
    return String(value).replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');
}

function requestMachineData(req) {
    return { name: text(req.body.name), type: text(req.body.type), store_id: req.user.store_id };
}

const store = endpoint(async (req, res) =>
    respond(
        req,
        res,
        true,
        'Berhasil mengambil data Store',
        await storeModel.getStoreById(req.user.store_id)
    )
);
const machines = endpoint(async (req, res) =>
    respond(
        req,
        res,
        true,
        'Berhasil mengambil data mesin',
        await storeModel.getMachineByStoreId(req.user.store_id)
    )
);
const storeName = endpoint(async (req, res) =>
    respond(
        req,
        res,
        true,
        'Berhasil mengambil data mesin',
        await storeModel.getStoreForMaklun(req.user.store_id)
    )
);
const createMachine = endpoint(async (req, res) => {
    if (!(await storeModel.createMachine(requestMachineData(req))))
        return respond(req, res, false, 'Gagal menyimpan data ke database', [], 500);
    updateStoreCache(req.user.store_id, 'machines');
    return respond(req, res, true, 'Mesin baru berhasil ditambahkan.');
});
const updateMachine = endpoint(async (req, res) => {
    const data = requestMachineData(req);
    data.machine_id = text(req.body.machine_id);
    if (!data.machine_id || data.machine_id === '0')
        throw new BusinessError('ID mesin tidak ditemukan.');
    if (!(await storeModel.updateMachine(data)))
        return respond(req, res, false, 'Gagal menyimpan data ke database', [], 500);
    updateStoreCache(req.user.store_id, 'machines');
    return respond(req, res, true, 'Mesin berhasil diperbaharui.');
});
const deleteMachine = endpoint(async (req, res) => {
    const id = req.body.machine_id ?? 0;
    if (!id || id === '0') throw new BusinessError('ID mesin tidak ditemukan.');
    if (!['number', 'string'].includes(typeof id))
        throw new BusinessError('Data mesin tidak valid.');
    if (!(await storeModel.deleteMachine(id, req.user.store_id)))
        return respond(req, res, false, 'Gagal menghapus mesin', [], 500);
    updateStoreCache(req.user.store_id, 'machines');
    return respond(req, res, true, 'Mesin berhasil dihapus.');
});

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

const storeLogo = endpoint(async (req, res) => {
    const requested = req.query.path;
    if (!requested || requested === '0' || typeof requested !== 'string')
        return respond(req, res, false, 'path required', [], 400);
    const match = /^store\/([^/\\\0:]+)$/.exec(requested);
    const filename = match?.[1];
    if (!filename || filename === '.' || filename === '..')
        return respond(req, res, false, 'Logo not found', [], 404);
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
        )
            return respond(req, res, false, 'Logo not found', [], 404);
        file = await fs.open(full, 'r');
        const info = await file.stat();
        if (!info.isFile()) return respond(req, res, false, 'Logo not found', [], 404);
        const buffer = Buffer.alloc(512);
        const { bytesRead } = await file.read(buffer, 0, 512, 0);
        const mime = logoMime(buffer.subarray(0, bytesRead));
        if (!mime) return respond(req, res, false, 'Logo not found', [], 404);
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
        if (['ENOENT', 'ENOTDIR', 'EISDIR', 'EINVAL'].includes(e.code) || e instanceof TypeError)
            return respond(req, res, false, 'Logo not found', [], 404);
        throw e;
    } finally {
        if (file) await file.close();
    }
});
module.exports = {
    store,
    createMachine,
    updateMachine,
    deleteMachine,
    machines,
    storeName,
    storeLogo,
};
