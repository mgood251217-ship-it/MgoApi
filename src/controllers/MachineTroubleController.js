const pool = require('../config/db');
const Model = require('../models/MachineTrouble');
const Media = require('../utils/centerMedia');
const transaction = require('../utils/transaction');

const BusinessError = require('../utils/BusinessError');
const { success } = require('../utils/response');

function id(value, label) {
    const text = String(value ?? '').trim();
    if (!/^[1-9]\d*$/.test(text) || Number(text) > 2147483647)
        throw new BusinessError(`${label} tidak valid.`);
    return Number(text);
}

function day(value, optional = false) {
    const text = String(value ?? '').trim();
    if (!text && optional) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text))
        throw new BusinessError('Tanggal perbaikan tidak valid.');
    const [year, month, date] = text.split('-').map(Number);
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (year < 1000 || month < 1 || month > 12 || date < 1 || date > daysInMonth[month - 1])
        throw new BusinessError('Tanggal perbaikan tidak valid.');
    return text;
}

function fields(body, storeId, troubleId = null) {
    const machineId = id(body.machine_id, 'Mesin');
    const rawOccurred = String(body.occurred_at ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?$/.test(rawOccurred))
        throw new BusinessError('Waktu kejadian tidak valid.');
    const occurredAt = rawOccurred.replace('T', ' ');
    const occurredDay = occurredAt.slice(0, 10);
    day(occurredDay);
    const damage = String(body.damage ?? '').trim();
    if (!damage) throw new BusinessError('Kerusakan wajib diisi.');
    if (damage.length > 10000) throw new BusinessError('Deskripsi kerusakan terlalu panjang.');
    const repair = String(body.repair ?? '').trim();
    const replacedComponents = String(body.replaced_components ?? '').trim();
    const notes = String(body.notes ?? '').trim();
    if (repair.length > 10000 || replacedComponents.length > 10000 || notes.length > 10000)
        throw new BusinessError('Keterangan terlalu panjang.');
    return {
        trouble_id: troubleId,
        store_id: storeId,
        machine_id: machineId,
        occurred_at: occurredAt.length === 16 ? `${occurredAt}:00` : occurredAt,
        occurred_date: occurredDay,
        damage,
        repair,
        replaced_components: replacedComponents,
        repair_date: day(body.repair_date, true),
        notes,
        created_by: null,
    };
}

async function withPhotos(row) {
    return {
        ...row,
        photos: (row.photos || []).map((photo) => {
            const folder = Media.troubleFolder(
                row.store_name,
                String(photo.file_date).slice(0, 10)
            );
            return {
                photo_id: Number(photo.photo_id),
                url: Media.url(folder, photo.file_name),
            };
        }),
    };
}

async function addPhotos(files, row, storeName, date) {
    const saved = [];
    const folder = Media.troubleFolder(storeName, date);
    try {
        for (const file of files || []) {
            const filename = await Media.image(file, folder);
            saved.push(filename);
        }
        await transaction(async (db) => {
            for (const filename of saved) await Model.addPhoto(row, filename, date, db);
        });
        return saved.map((file_name) => ({ url: Media.url(folder, file_name) }));
    } catch (error) {
        for (const filename of saved) await Media.remove(folder, filename);
        throw error;
    }
}

const MachineTroubleController = {
    async index(req, res) {
        const storeId = id(req.user.store_id, 'Cabang');
        const machineId = req.query.machine_id ? id(req.query.machine_id, 'Mesin') : null;
        const rows = await Model.list(storeId, machineId);
        return success(
            res,
            await Promise.all(rows.map(withPhotos)),
            'Riwayat trouble mesin berhasil diambil.'
        );
    },
    async create(req, res) {
        const storeId = id(req.user.store_id, 'Cabang'),
            data = fields(req.body, storeId),
            files = req.files || [];
        await Model.machine(data.machine_id, storeId).then((row) => {
            if (!row) throw new BusinessError('Mesin tidak ditemukan di cabang ini.');
        });
        const [[store]] = await pool.query('SELECT name FROM stores WHERE store_id=? LIMIT 1', [
            storeId,
        ]);
        if (!store) throw new BusinessError('Cabang tidak ditemukan.');
        data.created_by = Number(req.user.user_id);
        const troubleId = await Model.create(data);
        const photos = await addPhotos(files, troubleId, store.name, data.occurred_date);
        return success(
            res,
            { trouble_id: troubleId, photos },
            'Riwayat trouble berhasil ditambahkan.'
        );
    },
    async update(req, res) {
        const storeId = id(req.user.store_id, 'Cabang'),
            troubleId = id(req.body.trouble_id, 'Riwayat trouble'),
            data = fields(req.body, storeId, troubleId),
            existing = await Model.find(troubleId, storeId);
        if (!existing) throw new BusinessError('Riwayat trouble tidak ditemukan.');
        await Model.machine(data.machine_id, storeId).then((row) => {
            if (!row) throw new BusinessError('Mesin tidak ditemukan di cabang ini.');
        });
        await Model.update(data);
        const files = req.files || [];
        if (files.length)
            await addPhotos(files, troubleId, existing.store_name, data.occurred_date);
        return success(res, { trouble_id: troubleId }, 'Riwayat trouble berhasil diperbarui.');
    },
    async remove(req, res) {
        const storeId = id(req.user.store_id, 'Cabang'),
            troubleId = id(req.body.trouble_id, 'Riwayat trouble'),
            row = await Model.find(troubleId, storeId);
        if (!row) throw new BusinessError('Riwayat trouble tidak ditemukan.');
        await Model.deleteTrouble(troubleId, storeId);
        for (const photo of row.photos) {
            const folder = Media.troubleFolder(
                row.store_name,
                String(photo.file_date).slice(0, 10)
            );
            await Media.remove(folder, photo.file_name);
        }
        return success(res, [], 'Riwayat trouble berhasil dihapus.');
    },
    async removePhoto(req, res) {
        const storeId = id(req.user.store_id, 'Cabang'),
            troubleId = id(req.body.trouble_id, 'Riwayat trouble'),
            photoId = id(req.body.photo_id, 'Foto'),
            row = await Model.find(troubleId, storeId);
        if (!row) throw new BusinessError('Riwayat trouble tidak ditemukan.');

        const photo = row.photos.find((item) => Number(item.photo_id) === photoId);
        if (!photo) throw new BusinessError('Foto trouble tidak ditemukan.');
        if (!(await Model.deletePhoto(photoId, troubleId, storeId)))
            throw new BusinessError('Foto trouble gagal dihapus.');

        const folder = Media.troubleFolder(row.store_name, String(photo.file_date).slice(0, 10));
        await Media.remove(folder, photo.file_name);
        return success(res, [], 'Foto trouble berhasil dihapus.');
    },
};

module.exports = MachineTroubleController;
