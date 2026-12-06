const path = require('path');
const fs = require('fs/promises');
const db = require('../config/db');
const Schema = require('../models/Schema');
const asyncHandler = require('../middleware/asyncHandler');
const { success, error } = require('../utils/response');
const { compressImage } = require('../utils/imageHelpers');
const { effectiveProductionSections, requestedProductionSections } = require('../utils/userProduction');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const BusinessError = require('../utils/BusinessError');
const env = require('../config/env');
const userModel = require('../models/User');

const uploadDir = path.join(env.uploadPath, 'image/user');
const upper = value => value.replace(/[a-z]/g, letter => letter.toUpperCase());
const lower = value => value.replace(/[A-Z]/g, letter => letter.toLowerCase());
function text(value = '') {
  if (typeof value !== 'string') throw new BusinessError('Data user tidak valid.');
  return value.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');
}
function requestData(req) {
  const body = req.body || {}, id = parseInt(body.user_id, 10);
  return {
    id: Number.isSafeInteger(id) ? id : 0, name: upper(text(body.name)), username: lower(text(body.username)),
    password: body.password ?? '', initial: upper(text(body.initial)), role: upper(text(body.role)),
    store_id: req.user.store_id, picture: body.old_picture ?? '',
  };
}
function respond(req, res, ok, message = 'Success', data = []) {
  sendMgoNotificationHeaders(res, req.user.store_id);
  return res.json({ success: ok, message, data });
}
const endpoint = handler => asyncHandler(async (req, res) => {
  try { return await handler(req, res, new Schema(db)); }
  catch (e) {
    if (!e.business) throw e;
    return respond(req, res, false, e.message);
  }
});
const index = endpoint(async (req, res, schema) => {
  const rows = await userModel.getUsersByStoreId(req.user.store_id, schema);
  return respond(req, res, true, 'Success', rows.map(user => ({ ...user,
    production_sections: user.production_sections === null ? null : effectiveProductionSections(user.production_sections, user.role),
    picture_link: env.uploadUrl + '/image/user/' + (user.picture == null || user.picture === '' ? 'default.png' : user.picture),
  })));
});
const getInitial = endpoint(async (req, res) => respond(req, res, true, 'Berhasil mengambil Initial', await userModel.getUsersInitial(req.user.store_id)));

// Hanya nama file milik user yang sama boleh dihapus; old_picture bukan path terpercaya.
function photoPath(filename) {
  return typeof filename === 'string' && filename && filename !== 'default.png' &&
    !filename.includes('\\') && path.basename(filename) === filename ? path.join(uploadDir, filename) : null;
}
async function removePhoto(filename) {
  const file = photoPath(filename);
  if (file) await fs.unlink(file).catch(e => { if (e.code !== 'ENOENT') console.error('User photo cleanup:', e.code); });
}
const update = endpoint(async (req, res, schema) => {
  const data = requestData(req);
  if (!data.id) throw new BusinessError('ID user tidak ditemukan.');
  const previous = await userModel.getProductionSettings(data.id, data.store_id, schema);
  if (!previous) throw new BusinessError('User tidak ditemukan pada toko ini.');
  data.production_sections = requestedProductionSections(req.body, data.role, previous.production_sections, await userModel.hasProductionSections(schema));
  if (typeof data.password !== 'string') throw new BusinessError('Data user tidak valid.');
  data.picture = previous.picture;
  const errors = [];
  let uploaded, saved = false;
  try {
    if (req.file) {
      try { uploaded = await compressImage(req.file, uploadDir); data.picture = uploaded; }
      catch (e) { errors.push(e.message); }
    }
    if (await userModel.checkDuplicateUser(data)) errors.push('Username sudah digunakan oleh user lain.');
    if (errors.length) return respond(req, res, false, errors);
    if (!await userModel.updateUser(data, schema)) throw new BusinessError('Gagal memperbarui user.');
    saved = true;
    if (uploaded && req.body.old_picture === previous.picture) await removePhoto(previous.picture);
    updateStoreCache(data.store_id, 'users');
    return respond(req, res, true, 'User berhasil diperbarui.');
  } finally {
    if (uploaded && !saved) await removePhoto(uploaded);
  }
});

// Jalur Help lama dipertahankan sampai tahap migrasi Help; bukan bagian endpoint Users.
const createHelp = asyncHandler(async (req, res) => {
  const data = {
    user_id: req.user.user_id,
    category: (req.body.category || '').trim().toUpperCase(),
    subject: (req.body.subject || '').trim().toUpperCase(),
    detail: (req.body.detail || '').trim().toUpperCase(),
    status: (req.body.status || '').trim().toUpperCase(),
    datetime: (req.body.datetime || '').trim().toUpperCase(),
  };

  const created = await userModel.createHelp(data);

  if (!created) {
    return error(res, 'Gagal mengirim pengajuan');
  }

  return success(res, null, 'Berhasil mengirim pengajuan');
});

const updateHelpStatus = asyncHandler(async (req, res) => {
  const id = parseInt(req.body.id || '0', 10);
  const status = (req.body.status || '').trim().toUpperCase();

  const updated = await userModel.updateHelpStatus(id, status);

  if (!updated) {
    return error(res, 'Gagal update pengajuan');
  }

  return success(res, null, 'Berhasil update pengajuan');
});

const getHelps = asyncHandler(async (req, res) => {
  const data = await userModel.getHelps(req.user.user_id);
  return success(res, data, 'Berhasil mengambil data pengajuan');
});

module.exports = { index, update, getInitial, createHelp, updateHelpStatus, getHelps };
