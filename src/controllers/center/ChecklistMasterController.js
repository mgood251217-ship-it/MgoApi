const Checklist = require('../../models/center/Checklist');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/OperationsRequest');
const transaction = require('../../utils/centerTransaction');

const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');

const ChecklistMasterController = {
    async index(req, res) {
        return success(
            res,
            await transaction(
                async (db) => ({
                    tables: await Checklist.tree(null, true),
                    stores: (await Stores.visible('ALL')).map((s) => ({
                        id: Number(s.store_id),
                        name: s.name,
                    })),
                }),
                true
            )
        );
    },
    async save(req, res) {
        const type = Input.text(req.params.type),
            id = Input.id(req.params.id || 0, 'ID tidak valid.', 0),
            name = Input.text(req.body.name, 255, true);
        const data = await transaction(async (db) => {
            const [, column] = Checklist.spec(type),
                parent = column && !id ? Input.id(req.body[column]) : null;
            return {
                id: await Checklist.save(type, id, name, parent),
                name,
                ...(parent ? { [column]: parent } : {}),
            };
        });
        return success(res, data);
    },
    async delete(req, res) {
        await transaction((db) =>
            Checklist.remove(Input.text(req.params.type), Input.id(req.params.id))
        );
        return success(res);
    },
    async visibility(req, res) {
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
            const stores = await Stores.visible('ALL');
            if (ids.some((id) => !stores.some((s) => Number(s.store_id) === id)))
                throw new BusinessError('Toko tidak tersedia.');
            await Checklist.visibility(type, id, ids);
        });
        return success(res);
    },
};

module.exports = ChecklistMasterController;
