const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const env = require('../config/env');
const BusinessError = require('./BusinessError');
function target(folder, name) {
    if (!env.uploadPath || !env.uploadUrl)
        throw new BusinessError('Konfigurasi upload belum tersedia.');
    if (path.basename(name) !== name || name.includes('\\'))
        throw new BusinessError('Nama file tidak valid.');
    const root = path.resolve(env.uploadPath),
        full = path.resolve(root, folder, name);
    if (!full.startsWith(root + path.sep)) throw new BusinessError('Lokasi file tidak valid.');
    return full;
}
async function bytes(file, max) {
    if (
        !file ||
        Number(file.size ?? file.buffer?.length) <= 0 ||
        Number(file.size ?? file.buffer?.length) > max
    )
        throw new BusinessError('Ukuran file tidak valid.');
    return file.buffer ?? fs.readFile(file.path);
}
async function image(file, folder) {
    const buffer = await bytes(file, 5 * 1024 * 1024);
    let meta;
    try {
        meta = await sharp(buffer, { limitInputPixels: 100000000 }).metadata();
    } catch {
        throw new BusinessError('Foto harus berupa JPG, PNG, atau WebP yang valid.');
    }
    if (
        !['jpeg', 'png', 'webp'].includes(meta.format) ||
        !meta.width ||
        !meta.height ||
        meta.width > 10000 ||
        meta.height > 10000
    )
        throw new BusinessError('Gambar maksimal 10000 piksel per sisi.');
    const filename =
            crypto.randomBytes(16).toString('hex') +
            '.' +
            (meta.format === 'jpeg' ? 'jpg' : meta.format),
        destination = target(folder, filename);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    // Simpan hanya hasil dekode gambar, tanpa payload tambahan file asal.
    const data = await sharp(buffer).toBuffer();
    await fs.writeFile(destination, data, { flag: 'wx' });
    return filename;
}
async function video(file, folder) {
    if (
        !file ||
        Number(file.size ?? file.buffer?.length) <= 0 ||
        Number(file.size ?? file.buffer?.length) > 100 * 1024 * 1024
    )
        throw new BusinessError('Ukuran video harus antara 1 byte dan 100 MB.');
    const extension = path
        .extname(file.originalname || '')
        .slice(1)
        .toLowerCase();
    let head;
    if (file.buffer) head = file.buffer.subarray(0, 4096);
    else {
        const handle = await fs.open(file.path, 'r');
        try {
            head = Buffer.alloc(4096);
            const result = await handle.read(head, 0, 4096, 0);
            head = head.subarray(0, result.bytesRead);
        } finally {
            await handle.close();
        }
    }
    const valid =
        extension === 'mp4'
            ? head.length > 12 && head.toString('ascii', 4, 8) === 'ftyp'
            : extension === 'webm'
              ? head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) &&
                head.includes(Buffer.from('webm'))
              : extension === 'ogv' &&
                head.toString('ascii', 0, 4) === 'OggS' &&
                head.includes(Buffer.from('theora'));
    if (!valid) throw new BusinessError('File harus berupa video MP4, WebM, atau OGV yang valid.');
    const filename = crypto.randomBytes(16).toString('hex') + '.' + extension,
        destination = target(folder, filename);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    if (file.buffer) await fs.writeFile(destination, file.buffer, { flag: 'wx' });
    else await fs.copyFile(file.path, destination, require('node:fs').constants.COPYFILE_EXCL);
    return filename;
}
async function remove(folder, name) {
    if (!name) return;
    try {
        await fs.unlink(target(folder, name));
    } catch (e) {
        if (e.code !== 'ENOENT') console.error('Center media cleanup:', e.code || e.name);
    }
}
const branchFolder = (name, date) =>
    'image/branch_check/' + name.replace(/[^A-Za-z0-9_-]+/g, '_') + '/' + date.split('-').join('/');
const troubleFolder = (name, date) =>
    'trouble_mesin/' + name.replace(/[^A-Za-z0-9_-]+/g, '_') + '/' + date.split('-').join('/');
const url = (folder, name) =>
    env.uploadUrl.replace(/\/+$/, '') + '/' + folder + '/' + encodeURIComponent(name);
module.exports = { image, video, remove, branchFolder, troubleFolder, url };
