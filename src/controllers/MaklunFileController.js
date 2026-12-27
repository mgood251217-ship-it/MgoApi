const Model = require('../models/OrderMaklunFile');
const pool = require('../config/db');
const Schema = require('../models/Schema');
const Notification = require('./NotificationController');
const Input = require('../requests/MaklunFileRequest');
const Drive = require('../utils/googleDrive');

const { success } = require('../utils/response');
const BusinessError = require('../utils/BusinessError');
const { updateStoreCache } = require('../utils/cacheHelpers');
const { extname } = require('node:path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

function driveFileName(name, order, driveId) {
    const extension = extname(name);
    return `${name.slice(0, name.length - extension.length)} [ORDER-${order}-${driveId}]${extension}`;
}

async function owned(req, write = false) {
    const order = Input.id(req.body?.order_id ?? req.query.order_id);
    return { order, scope: await Model.access(order, req.user.store_id, write) };
}

const MaklunFileController = {
    async list(req, res, next) {
        return (async (req, res) => {
            const { order, scope } = await owned(req);
            return success(res, {
                can_upload: scope.can_upload,
                files: await Model.list(order, scope.can_upload),
            });
        })(req, res, next);
    },
    async start(req, res, next) {
        return (async (req, res) => {
            const { order, scope } = await owned(req, true),
                data = Input.file(req.body);
            const userId = req.user.user_id;
            if (req.body.upload_id) {
                const requested = await Model.find(Input.id(req.body.upload_id), order);
                if (!requested)
                    throw new BusinessError('Pilih kembali file asli untuk melanjutkan unggahan.');
                // Aplikasi lama bisa memilih sesi berdasarkan nama dan ukuran milik pengguna lain.
                const previous =
                    Number(requested.user_id) === Number(userId)
                        ? requested
                        : await Model.findPending(order, userId, data.name, data.size);
                if (previous) {
                    if (
                        Number(previous.ready) === 1 ||
                        !previous.upload_url ||
                        previous.name !== data.name ||
                        Number(previous.size) !== data.size
                    )
                        throw new BusinessError(
                            'Pilih kembali file asli untuk melanjutkan unggahan.'
                        );
                    return success(res, {
                        id: previous.id,
                        upload_url: previous.upload_url,
                    });
                }
            }
            const startedAt = new Date();
            const folder = await Drive.folder(scope.store_id, scope.store_name, startedAt);
            const generated = await (
                    await Drive.request('drive/v3/files/generateIds?count=1&space=drive')
                ).json(),
                id = generated.ids?.[0];
            if (!id) throw new BusinessError('ID file Google Drive tidak tersedia.');
            const upload = await Drive.request(
                'upload/drive/v3/files?uploadType=resumable&fields=id',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Upload-Content-Type': data.mime_type,
                        'X-Upload-Content-Length': String(data.size),
                    },
                    body: JSON.stringify({
                        id,
                        name: driveFileName(data.name, order, id),
                        parents: [folder],
                        appProperties: { mgo_order: String(order) },
                    }),
                }
            );
            const url = upload.headers.get('location');
            if (!url || !url.startsWith('https://www.googleapis.com/upload/'))
                throw new BusinessError('Sesi upload Drive tidak valid.');
            const local = await Model.insert(
                {
                    ...data,
                    order_id: order,
                    user_id: userId,
                    drive_file_id: id,
                    upload_url: url,
                },
                startedAt
            );
            return success(res, { id: local, upload_url: url });
        })(req, res, next);
    },
    async progress(req, res, next) {
        return (async (req, res) => {
            const { order } = await owned(req, true),
                row = await Model.find(Input.id(req.body.id), order);
            if (!row) throw new BusinessError('Lampiran tidak ditemukan.');
            if (row.ready) return success(res, { offset: Number(row.size) });
            const url = new URL(row.upload_url);
            if (url.origin !== 'https://www.googleapis.com' || !url.pathname.startsWith('/upload/'))
                throw new BusinessError('Sesi upload tidak valid.');
            const response = await Drive.request(url.pathname.slice(1) + url.search, {
                method: 'PUT',
                headers: { 'Content-Range': 'bytes */' + row.size },
                body: Buffer.alloc(0),
            });
            if (response.ok) return success(res, { offset: Number(row.size) });
            if (response.status !== 308)
                throw new BusinessError(
                    'Sesi unggahan kedaluwarsa. Hapus unggahan tertunda lalu unggah kembali.'
                );
            const range = response.headers.get('range'),
                offset = range ? Number(range.split('-').at(-1)) + 1 : 0;
            if (!Number.isSafeInteger(offset) || offset < 0 || offset > Number(row.size))
                throw new BusinessError('Posisi unggahan Drive tidak valid.');
            return success(res, { offset });
        })(req, res, next);
    },
    async complete(req, res, next) {
        return (async (req, res) => {
            const { order, scope } = await owned(req, true),
                row = await Model.find(Input.id(req.body.id), order);
            if (!row) throw new BusinessError('Lampiran tidak ditemukan.');
            const response = await Drive.request(
                'drive/v3/files/' +
                    encodeURIComponent(row.drive_file_id) +
                    '?fields=id,size,trashed,appProperties'
            );
            if (!response.ok) throw new BusinessError('Unggahan belum selesai.');
            const file = await response.json();
            if (
                file.trashed ||
                String(file.size) !== String(row.size) ||
                file.appProperties?.mgo_order !== String(order)
            )
                throw new BusinessError('Isi unggahan belum sesuai. Silakan lanjutkan upload.');
            if (!row.ready) {
                await Model.complete(row.id);
                const notification = Notification.create(pool, Schema);
                let destinations = [];
                try {
                    destinations = await Model.destinations(order, scope.store_id);
                } catch (error) {
                    console.error('Maklun file destinations:', error.code || error.name);
                }
                for (const destination of destinations) {
                    try {
                        const notified = await notification.maklunFileUploaded(
                            scope.store_id,
                            destination,
                            order,
                            row.name
                        );
                        if (notified) updateStoreCache(destination, ['maklun', 'notifications']);
                    } catch (error) {
                        console.error('Maklun file notification:', error.code || error.name);
                    }
                }
            }
            return success(res, null, 'File berhasil diunggah.');
        })(req, res, next);
    },
    async remove(req, res, next) {
        return (async (req, res) => {
            const { order } = await owned(req, true),
                row = await Model.find(Input.id(req.body.id), order);
            if (!row) throw new BusinessError('Lampiran tidak ditemukan.');
            await Drive.request('drive/v3/files/' + encodeURIComponent(row.drive_file_id), {
                method: 'DELETE',
            });
            await Model.remove(row.id);
            return success(res);
        })(req, res, next);
    },
    async download(req, res, next) {
        return (async (req, res) => {
            const { order } = await owned(req),
                row = await Model.find(Input.id(req.query.id), order);
            if (!row?.ready) throw new BusinessError('File belum tersedia.');
            const response = await Drive.request(
                'drive/v3/files/' + encodeURIComponent(row.drive_file_id) + '?alt=media',
                { stream: true }
            );
            if (!response.ok) throw new BusinessError('File Drive tidak tersedia.');
            res.set({
                'Content-Type': 'application/octet-stream',
                'Content-Disposition':
                    "attachment; filename*=UTF-8''" + encodeURIComponent(row.name),
                'Cache-Control': 'no-store',
            });
            await pipeline(Readable.fromWeb(response.body), res);
        })(req, res, next);
    },
};

module.exports = MaklunFileController;
