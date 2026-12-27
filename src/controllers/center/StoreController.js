const path = require('path');
const fs = require('fs/promises');
const Model = require('../../models/center/Store');
const User = require('../../models/center/User');
const Auth = require('../../models/center/Auth');
const Ticket = require('../../models/center/DesktopLoginTicket');
const Notification = require('../NotificationController');
const Schema = require('../../models/Schema');
const Request = require('../../requests/center/StoreRequest');
const Input = require('../../requests/center/ManagementRequest');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const { compressImage } = require('../../utils/imageHelpers');
const { comparePassword } = require('../../utils/password');
const env = require('../../config/env');

const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');

function save(creating) {
    return async (req, res) => {
        const data = Request.validate(req.body, creating),
            id = creating ? null : Input.id(req.params.storeId);
        let logo,
            committed = false;
        try {
            const result = await transaction(async (db) => {
                const model = Model,
                    users = User,
                    admin = req.administrator.administrator_id;
                const previous = id ? await model.authorize(id, admin, true) : null;
                let owner;
                if (data.owner_id) {
                    owner = await users.find(data.owner_id, true);
                    if (!owner || Number(owner.is_deleted))
                        throw new BusinessError('Manager toko tidak tersedia.');
                    await model.authorize(owner.store_id, admin, true);
                }
                if (creating) {
                    data.logo = 'logo.png';
                    data.administrator =
                        req.administrator.access === 'ALL'
                            ? req.body.administrator == null
                                ? null
                                : Input.text(req.body.administrator)
                            : req.administrator.access;
                    if (req.file) {
                        logo = await compressImage(
                            req.file,
                            path.join(env.uploadPath, 'image/store'),
                            200 * 1024
                        );
                        data.logo = logo;
                    }
                }
                const store = id ? await model.save(data, id) : await model.save(data);
                if (data.owner_id) await model.owner(data.owner_id, store);
                const labels = {
                    name: 'nama',
                    address: 'alamat',
                    nomor: 'nomor telepon',
                    branch: 'cabang',
                    owner_id: 'manager',
                    email: 'email',
                };
                const fields = previous
                    ? Object.keys(labels)
                          .filter((key) => String(previous[key] ?? '') !== String(data[key] ?? ''))
                          .map((key) => labels[key])
                    : [];
                const notified =
                    !!fields.length &&
                    (await Notification.create(db, Schema).centerChanged(
                        'STORE_UPDATE',
                        store,
                        admin,
                        { fields: fields.join(', ') }
                    ));
                return { store, notified, oldStore: owner?.store_id };
            });
            committed = true;
            return success(
                res,
                {
                    store_id: result.store,
                    cache_updated: publish(
                        [result.store, result.oldStore],
                        result.notified ? ['users', 'notifications'] : ['users']
                    ),
                },
                creating ? 'Toko berhasil ditambahkan.' : 'Cabang berhasil diperbarui.'
            );
        } finally {
            if (logo && !committed)
                await fs
                    .unlink(path.join(env.uploadPath, 'image/store', logo))
                    .catch((error) => console.error('Center logo cleanup:', error.code));
        }
    };
}

function desktop(type) {
    return async (req, res) => {
        const store = Input.id(req.params.storeId),
            url = await transaction(async (db) => {
                const admin = req.administrator.administrator_id,
                    row = await Model.authorize(store, admin, true),
                    user = await User.find(
                        type === 'user' ? Input.id(req.params.id) : row.owner_id,
                        true
                    );
                if (!user || Number(user.store_id) !== store || Number(user.is_deleted))
                    throw new BusinessError(
                        type === 'user'
                            ? 'User tidak aktif atau sudah pindah toko. Muat ulang halaman.'
                            : 'Manager toko belum tersedia atau sudah pindah toko. Periksa pengaturan toko.'
                    );
                return (
                    'mgodesktop://login?ticket=' +
                    (await Ticket.issue(admin, store, user.user_id, type))
                );
            });
        return success(
            res,
            { url },
            'Buka MgoDesktop untuk mengelola ' + (type === 'user' ? 'user.' : 'toko.')
        );
    };
}

const StoreController = {
    async context(req, res) {
        const result = await transaction(async (db) => {
            const specifications = [
                ['category_id', 'SELECT store_id FROM categories WHERE category_id=?'],
                ['product_id', 'SELECT store_id FROM products WHERE product_id=?'],
                ['finishing_id', 'SELECT store_id FROM finishings WHERE finishing_id=?'],
            ];
            for (const [key, sql] of specifications) {
                if (!req.query[key]) continue;
                const [[row]] = await db.query(sql, [Input.id(req.query[key])]);
                if (!row) throw new (require('../../utils/BusinessError'))('Data tidak ditemukan.');
                await Model.authorize(row.store_id, req.administrator.administrator_id);
                return { store_id: row.store_id };
            }
            throw new (require('../../utils/BusinessError'))('Pilih toko terlebih dahulu.');
        }, true);
        return success(res, result);
    },
    async index(req, res) {
        return success(
            res,
            await transaction(
                async (db) => ({
                    stores: await Model.visible(req.administrator.access, true),
                    all_users: await Model.users(req.administrator.access),
                }),
                true
            )
        );
    },
    async options(req, res) {
        return success(
            res,
            await transaction(
                async (db) =>
                    (
                        await Model.visible(
                            req.query.all === '1' ? 'ALL' : req.administrator.access
                        )
                    ).map(({ store_id, name }) => ({ store_id, name })),
                true
            )
        );
    },
    async create(req, res, next) {
        return save(true)(req, res, next);
    },
    async update(req, res, next) {
        return save(false)(req, res, next);
    },
    async copy(req, res) {
        const data = Request.copy(req.body),
            person = await Auth.credentials(req.administrator.username.toLowerCase());
        if (!person || !(await comparePassword(data.password, person.password)))
            throw new BusinessError('Sandi salah. Data tidak diimpor.');
        const counts = await transaction((db) =>
            require('./CatalogController').copy(
                db,
                data.source,
                data.target,
                req.administrator.administrator_id
            )
        );
        const modules = Object.keys(counts).filter((key) => key !== 'product_variant_price_tiers');
        modules.push('product_price_tiers');
        return success(
            res,
            { counts, cache_updated: publish([data.target], modules) },
            'Katalog berhasil diimpor.'
        );
    },
    async desktop(req, res, next) {
        return desktop('store')(req, res, next);
    },
    async desktopUser(req, res, next) {
        return desktop('user')(req, res, next);
    },
};

module.exports = StoreController;
