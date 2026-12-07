const path = require('path');
const fs = require('fs/promises');
const env = require('../config/env');
const { dateTime } = require('./orderValues');
const { compressImage } = require('./imageHelpers');
const BusinessError = require('./BusinessError');

function storeFolder(name) {
    // preg_replace PHP bekerja per byte UTF-8 pada nama folder ini.
    return Buffer.from(String(name ?? 'Toko'), 'utf8')
        .toString('latin1')
        .replace(/[^a-zA-Z0-9_-]/g, '_');
}

function datedFolder(base, name, date) {
    return base + storeFolder(name) + '/' + dateTime(date).slice(0, 10).replace(/-/g, '/') + '/';
}

const inside = (root, file) => {
    const relative = path.relative(root, file);
    return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

const validFile = (file) =>
    typeof file === 'string' &&
    file !== '' &&
    !file.includes('\\') &&
    path.basename(file) === file &&
    file !== '.' &&
    file !== '..' &&
    !file.includes(':');

function paths(kind, name, date, file = '') {
    if (!['bukti', 'buktitf'].includes(kind)) throw Error('Jenis bukti tidak valid.');
    const base = path.join(env.uploadPath, 'image', kind),
        folder = datedFolder(base + path.sep, name, date);
    return {
        root: base,
        folder,
        file: path.join(folder, file),
        fallback: path.join(base, storeFolder(name), file),
    };
}

async function upload(file, kind, name, date) {
    const target = paths(kind, name, date);
    await fs.mkdir(target.root, {
        recursive: true,
    });
    const root = await fs.realpath(target.root);
    let ancestor = target.folder;
    while (true) {
        try {
            const resolved = await fs.realpath(ancestor);
            if (!inside(root, resolved)) throw new BusinessError('Lokasi unggahan tidak valid.');
            break;
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            const parent = path.dirname(ancestor);
            if (parent === ancestor) throw error;
            ancestor = parent;
        }
    }
    await fs.mkdir(target.folder, {
        recursive: true,
    });
    if (!inside(root, await fs.realpath(target.folder)))
        throw new BusinessError('Lokasi unggahan tidak valid.');
    return {
        file: await compressImage(file, target.folder),
        folder: target.folder,
    };
}

async function removeFile(root, file) {
    const info = await fs.lstat(file).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
    });
    if (!info) return false;
    if (!info.isFile() || info.isSymbolicLink())
        throw new BusinessError('Lokasi bukti tidak valid.');
    const base = await fs.realpath(root),
        parent = await fs.realpath(path.dirname(file));
    if (!inside(base, parent)) throw new BusinessError('Lokasi bukti tidak valid.');
    await fs.unlink(file);
    return true;
}

async function remove(kind, name, date, file) {
    if (!validFile(file)) throw new BusinessError('Nama berkas bukti tidak valid.');
    const target = paths(kind, name, date, file);
    if (!(await removeFile(target.root, target.file)))
        await removeFile(target.root, target.fallback);
    return target;
}

module.exports = {
    storeFolder,
    datedFolder,
    paths,
    validFile,
    upload,
    remove,
};
