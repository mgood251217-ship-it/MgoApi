const Model = require('../models/OrderMaklunFile');
const Input = require('../requests/MaklunFileRequest');
const Drive = require('../utils/googleDrive');
const handler = require('../middleware/asyncHandler');
const { success } = require('../utils/response');
const BusinessError = require('../utils/BusinessError');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
async function owned(req, write = false) {
    const order = Input.id(req.body?.order_id ?? req.query.order_id);
    return { order, scope: await Model.access(order, req.user.store_id, write) };
}
const list = handler(async (req, res) => {
    const { order, scope } = await owned(req);
    return success(res, {
        can_upload: scope.can_upload,
        files: await Model.list(order, scope.can_upload),
    });
});
const start = handler(async (req, res) => {
    const { order, scope } = await owned(req, true),
        data = Input.file(req.body);
    if (req.body.upload_id) {
        const previous = await Model.find(Input.id(req.body.upload_id), order);
        if (
            !previous ||
            previous.ready ||
            previous.name !== data.name ||
            Number(previous.size) !== data.size
        )
            throw new BusinessError('Pilih kembali file asli untuk melanjutkan unggahan.');
        return success(res, { id: previous.id, upload_url: previous.upload_url });
    }
    const folder = await Drive.folder(scope.store_id, scope.store_name);
    const generated = await (
            await Drive.request('drive/v3/files/generateIds?count=1&space=drive')
        ).json(),
        id = generated.ids[0];
    const upload = await Drive.request('upload/drive/v3/files?uploadType=resumable&fields=id', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Upload-Content-Type': data.mime_type,
            'X-Upload-Content-Length': String(data.size),
        },
        body: JSON.stringify({
            id,
            name: data.name,
            parents: [folder],
            appProperties: { mgo_order: String(order) },
        }),
    });
    const url = upload.headers.get('location');
    if (!url || !url.startsWith('https://www.googleapis.com/upload/'))
        throw new BusinessError('Sesi upload Drive tidak valid.');
    const local = await Model.insert({
        ...data,
        order_id: order,
        user_id: req.user.user_id,
        drive_file_id: id,
        upload_url: url,
    });
    return success(res, { id: local, upload_url: url });
});
const progress = handler(async (req, res) => {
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
});
const complete = handler(async (req, res) => {
    const { order } = await owned(req, true),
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
    await Model.complete(row.id);
    return success(res, null, 'File berhasil diunggah.');
});
const remove = handler(async (req, res) => {
    const { order } = await owned(req, true),
        row = await Model.find(Input.id(req.body.id), order);
    if (!row) throw new BusinessError('Lampiran tidak ditemukan.');
    await Drive.request('drive/v3/files/' + encodeURIComponent(row.drive_file_id), {
        method: 'DELETE',
    });
    await Model.remove(row.id);
    return success(res);
});
const download = handler(async (req, res) => {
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
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(row.name),
        'Cache-Control': 'no-store',
    });
    await pipeline(Readable.fromWeb(response.body), res);
});
module.exports = { list, start, progress, complete, remove, download };
