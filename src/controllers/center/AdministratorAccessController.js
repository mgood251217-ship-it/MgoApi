const AdministratorAccess = require('../../models/center/AdministratorAccess');
const Request = require('../../requests/center/AdministratorAccessRequest');
const { definitions, keys } = require('../../utils/centerPermissions');
const transaction = require('../../utils/centerTransaction');
const BusinessError = require('../../utils/BusinessError');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');

const index = asyncHandler(async (req, res) => {
    const data = await transaction(async (db) => {
        const administrators = await AdministratorAccess.administrators();
        const id = Number(req.query.administrator_id) || 0;
        return {
            ready: await AdministratorAccess.available(),
            administrators,
            definitions,
            selectedId: id,
            selected: administrators.find((row) => Number(row.administrator_id) === id) || null,
            permissions: await AdministratorAccess.permissions(id),
        };
    }, true);
    return success(res, data);
});
const current = asyncHandler(async (req, res) =>
    success(res, {
        definitions,
        permissions: await AdministratorAccess.permissions(req.administrator.administrator_id),
        all: req.administrator.access === 'ALL',
    })
);
const save = asyncHandler(async (req, res) => {
    const { id, selected } = Request.validate(req.body);
    await transaction(async (db) => {
        if (!(await AdministratorAccess.available()))
            throw new BusinessError('Jalankan SQL administrator_permissions.sql terlebih dahulu.');
        const target = await AdministratorAccess.lock(id);
        if (!target || target.access === 'ALL')
            throw new BusinessError('Izin akun ALL tidak dapat dibatasi melalui halaman ini.');
        for (const key of keys)
            await AdministratorAccess.save(id, key, Number(selected.includes(key)));
    });
    return success(
        res,
        [],
        'Akses administrator disimpan. Berlaku pada request berikutnya tanpa login ulang.'
    );
});
module.exports = { index, current, save };
