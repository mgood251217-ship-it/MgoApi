const path = require('path');
const fs = require('fs/promises');
const Model = require('../../models/center/User');
const Stores = require('../../models/center/Store');
const Notification = require('../NotificationController');
const Schema = require('../../models/Schema');
const Request = require('../../requests/center/UserRequest');
const Input = require('../../requests/center/ManagementRequest');
const {
    effectiveProductionSections,
    requestedProductionSections,
} = require('../../utils/userProduction');
const { hashPassword } = require('../../utils/password');
const { compressImage } = require('../../utils/imageHelpers');
const env = require('../../config/env');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');

const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');

function save(creating) {
    return async (req, res) => {
        const data = Request.validate(req.body, creating),
            id = creating ? null : Input.id(req.params.id);
        let picture,
            committed = false;
        try {
            const result = await transaction(async (db) => {
                const model = Model,
                    stores = Stores,
                    admin = req.administrator.administrator_id;
                await stores.authorize(data.store_id, admin, true);
                const previous = id ? await model.find(id, true) : null;
                if (id && !previous) throw new BusinessError('User tidak ditemukan.');
                if (previous) await stores.authorize(previous.store_id, admin, true);
                if (
                    id
                        ? await model.duplicate(data.username, id)
                        : await model.duplicate(data.username)
                )
                    throw new BusinessError('Username sudah digunakan oleh user lain.');
                data.production_sections = requestedProductionSections(
                    req.body,
                    data.role,
                    previous?.production_sections ?? [],
                    await model.productionAvailable()
                );
                if (creating || (req.body.password && req.body.password !== '0'))
                    data.password = await hashPassword(req.body.password);
                if (req.file) {
                    picture = await compressImage(
                        req.file,
                        path.join(env.uploadPath, 'image/user')
                    );
                    data.picture = picture;
                } else if (creating) data.picture = '';
                const user = id ? await model.save(data, id) : await model.save(data);
                const notified =
                    creating &&
                    (await Notification.create(db, Schema).centerChanged(
                        'USER_CREATE',
                        data.store_id,
                        admin,
                        { user_id: user }
                    ));
                return {
                    id: user,
                    stores: [data.store_id, previous?.store_id],
                    notified,
                };
            });
            committed = true;
            const updated = publish(
                result.stores,
                result.notified ? ['users', 'notifications'] : ['users']
            );
            return success(
                res,
                { user_id: result.id, cache_updated: updated },
                creating ? 'User berhasil ditambahkan.' : 'User berhasil diperbarui.'
            );
        } finally {
            if (picture && !committed)
                await fs
                    .unlink(path.join(env.uploadPath, 'image/user', picture))
                    .catch((error) => console.error('Center photo cleanup:', error.code));
        }
    };
}
function deleted(value) {
    return async (req, res) => {
        const id = Input.id(req.params.id),
            store = await transaction(async (db) => {
                const model = Model,
                    row = await model.find(id, true);
                if (!row) throw new BusinessError('User tidak ditemukan.');
                await Stores.authorize(row.store_id, req.administrator.administrator_id, true);
                await model.deleted(id, value);
                return row.store_id;
            });
        return success(
            res,
            { cache_updated: publish([store], ['users']) },
            value ? 'User berhasil dihapus.' : 'User berhasil dipulihkan.'
        );
    };
}

const UserController = {
    async index(req, res) {
        return success(
            res,
            await transaction(async (db) => {
                const model = Model,
                    groupedUsers = Object.create(null);
                for (const row of await model.listing(req.administrator.access)) {
                    row.production_sections = effectiveProductionSections(
                        row.production_sections,
                        row.role
                    );
                    row.picture_link =
                        env.uploadUrl.replace(/\/+$/, '') +
                        '/image/user/' +
                        encodeURIComponent(row.picture || 'default.png');
                    (groupedUsers[row.store_name || 'Tanpa Toko'] ||= []).push(row);
                }
                const deletedUsers = await model.listing(req.administrator.access, true);
                for (const row of deletedUsers) {
                    row.production_sections = effectiveProductionSections(
                        row.production_sections,
                        row.role
                    );
                    row.picture_link =
                        env.uploadUrl.replace(/\/+$/, '') +
                        '/image/user/' +
                        encodeURIComponent(row.picture || 'default.png');
                }
                return {
                    groupedUsers: Object.keys(groupedUsers).length ? groupedUsers : [],
                    deletedUsers,
                    stores: await Stores.visible(req.administrator.access),
                    productionSectionsAvailable: await model.productionAvailable(),
                };
            }, true)
        );
    },
    async create(req, res, next) {
        return save(true)(req, res, next);
    },
    async update(req, res, next) {
        return save(false)(req, res, next);
    },
    async delete(req, res, next) {
        return deleted(1)(req, res, next);
    },
    async restore(req, res, next) {
        return deleted(0)(req, res, next);
    },
    async move(req, res) {
        const id = Input.id(req.params.id),
            target = Input.id(req.body.store_id),
            result = await transaction(async (db) => {
                const model = Model,
                    row = await model.find(id, true),
                    stores = Stores,
                    admin = req.administrator.administrator_id;
                if (!row) throw new BusinessError('User tidak ditemukan.');
                for (const store of [...new Set([row.store_id, target])].sort((a, b) => a - b))
                    await stores.authorize(store, admin, true);
                if (Number(row.store_id) === target) return { stores: [], notified: false };
                await model.move(id, target);
                const notification = Notification.create(db, Schema),
                    data = {
                        user_id: id,
                        from_store_id: row.store_id,
                        to_store_id: target,
                    };
                const notified = await notification.centerChanged('USER_MOVE', target, admin, data);
                await notification.centerChanged('USER_MOVE', row.store_id, admin, data);
                return { stores: [row.store_id, target], notified };
            });
        return success(
            res,
            {
                cache_updated: publish(
                    result.stores,
                    result.notified ? ['users', 'notifications'] : ['users']
                ),
            },
            'User berhasil dipindahkan.'
        );
    },
    async migrate(req, res) {
        const source = Input.id(req.body.source_user_id),
            target = Input.id(req.body.target_user_id),
            store = Input.id(req.body.store_id);
        if (source === target) throw new BusinessError('User tujuan harus berbeda dari user asal.');
        const count = await transaction(async (db) => {
            const model = Model;
            await Stores.authorize(store, req.administrator.administrator_id, true);
            const rows = new Map();
            for (const id of [source, target].sort((a, b) => a - b))
                rows.set(id, await model.find(id, true));
            if (
                !rows.get(source) ||
                !rows.get(target) ||
                Number(rows.get(source).store_id) !== store ||
                Number(rows.get(target).store_id) !== store ||
                Number(rows.get(target).is_deleted) !== 0
            )
                throw new BusinessError(
                    'User asal dan user tujuan harus berada di toko yang sama. User tujuan harus aktif.'
                );
            const count = await model.migrate(source, target, store);
            if (!count)
                throw new BusinessError(
                    'Tidak ada order user asal pada toko ini yang perlu dimigrasikan.'
                );
            return count;
        });
        return success(
            res,
            { count, cache_updated: publish([store], ['orders']) },
            `${count} order berhasil dipindahkan.`
        );
    },
};

module.exports = UserController;
