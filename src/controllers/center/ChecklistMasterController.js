const Checklist = require('../../models/center/Checklist');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/OperationsRequest');
const transaction = require('../../utils/centerTransaction');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
const index = asyncHandler(async (req, res) =>
    success(
        res,
        await transaction(
            async (db) => ({
                tables: await Checklist.tree(null, true, db),
                stores: (await Stores.visible('ALL', db)).map((s) => ({
                    id: Number(s.store_id),
                    name: s.name,
                })),
            }),
            true
        )
    )
);
const save = asyncHandler(async (req, res) => {
    const type = Input.text(req.params.type),
        id = Input.id(req.params.id || 0, 'ID tidak valid.', 0),
        name = Input.text(req.body.name, 255, true);
    const data = await transaction(async (db) => {
        const [, column] = Checklist.spec(type),
            parent = column && !id ? Input.id(req.body[column]) : null;
        return {
            id: await Checklist.save(type, id, name, parent, db),
            name,
            ...(parent ? { [column]: parent } : {}),
        };
    });
    return success(res, data);
});
const remove = asyncHandler(async (req, res) => {
    await transaction((db) =>
        Checklist.remove(Input.text(req.params.type), Input.id(req.params.id), db)
    );
    return success(res);
});
const visibility = asyncHandler(async (req, res) => {
    const type = Input.text(req.body.entity_type),
        id = Input.id(req.body.entity_id),
        value = req.body.store_ids ?? '',
        raw = Array.isArray(value)
            ? value
            : Input.text(value) === ''
              ? []
              : Input.text(value).split(','),
        ids = Input.ids(raw);
    await transaction(async (db) => {
        const stores = await Stores.visible('ALL', db);
        if (ids.some((id) => !stores.some((s) => Number(s.store_id) === id)))
            throw new BusinessError('Toko tidak tersedia.');
        await Checklist.visibility(type, id, ids, db);
    });
    return success(res);
});
module.exports = { index, save, delete: remove, visibility };
