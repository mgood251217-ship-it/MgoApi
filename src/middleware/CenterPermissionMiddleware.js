const pool = require('../config/db');
const AdministratorAccess = require('../models/center/AdministratorAccess');
const { requiredFor } = require('../utils/centerPermissions');
const asyncHandler = require('./asyncHandler');
const { error } = require('../utils/response');

function permit(action) {
    return asyncHandler(async (req, res, next) => {
        if (req.administrator.access === 'ALL') return next();
        const rules = await AdministratorAccess.permissions(
            req.administrator.administrator_id,
            pool
        );
        if (
            requiredFor(action, req.body).some(
                (key) => Object.hasOwn(rules, key) && rules[key] !== 1
            )
        )
            return error(
                res,
                'Anda tidak memiliki izin untuk tindakan ini. Hubungi administrator dengan akses ALL.',
                403
            );
        return next();
    });
}
// Dipakai endpoint cabang yang akan dimigrasikan berikutnya; tidak menerima access dari body/JWT.
const store = asyncHandler(async (req, res, next) => {
    const id = req.params.storeId;
    if (!/^[1-9]\d*$/.test(id || '') || !Number.isSafeInteger(Number(id)))
        return error(res, 'Toko tidak valid.', 400);
    const [[row]] = await pool.query('SELECT store_id,administrator FROM stores WHERE store_id=?', [
        id,
    ]);
    if (!row) return error(res, 'Toko tidak ditemukan.', 404);
    if (
        req.administrator.access !== 'ALL' &&
        (!req.administrator.access || String(row.administrator) !== req.administrator.access)
    )
        return error(res, 'Anda tidak memiliki akses ke toko ini.', 403);
    req.centerStore = Number(row.store_id);
    return next();
});
module.exports = { permit, store };
