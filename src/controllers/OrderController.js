const OrderItemRequest = require('../requests/OrderItemRequest');
const OrderRequest = require('../requests/OrderRequest');
const pool = require('../config/db');
const retryTransaction = require('../utils/retryTransaction');
const Project = require('../models/Project');
const Discount = require('../models/OrderDiscount');
const Notification = require('./NotificationController');
const Items = require('./OrderItemController');
const Tier = require('./ProductPriceTierController');
const asyncHandler = require('../middleware/asyncHandler');
const { number, integer, dateTime, encrypt } = require('../utils/orderValues');
const { validateDateRange } = require('../utils/dateRange');
const { productionOrderCategories } = require('../utils/userProduction');
const {
    updateStoreCache,
    updateOrderTrigger,
    sendMgoNotificationHeaders,
} = require('../utils/cacheHelpers');
const BusinessError = require('../utils/BusinessError');

const dbFor = (connection) => ({
    query: (sql, values) =>
        connection.query(
            {
                sql,
                dateStrings: true,
            },
            values
        ),
});

const reply = (req, res, success, message, data = [], status = 200) => {
    sendMgoNotificationHeaders(res, req.user.store_id);
    return res.status(status).json({
        success,
        message,
        data,
    });
};

const endpoint = (handler, status = 200) =>
    asyncHandler(async (req, res) => {
        try {
            await handler(req, res, new Items(dbFor(pool), req.user.store_id));
        } catch (e) {
            if (!e.business) console.error('Order:', e);
            return reply(
                req,
                res,
                false,
                e.business ? e.message : 'Gagal memproses order. Silakan coba lagi.',
                [],
                e.business ? (e.status ?? status) : 500
            );
        }
    });

async function transaction(req, work) {
    return retryTransaction((connection) => work(new Items(dbFor(connection), req.user.store_id)));
}

const index = endpoint(async (req, res, items) => {
    const user = req.user,
        store = Number(user.store_id),
        role = String(user.role).toUpperCase(),
        search = String(req.query.search ?? '').trim(),
        today = dateTime().slice(0, 10),
        startDate = String(req.query.start_date ?? '').trim() || today,
        endDate = String(req.query.end_date ?? '').trim() || today;
    validateDateRange(startDate, endDate);
    const start = startDate + ' 00:00:00',
        end = endDate + ' 23:59:59';
    const all = ['PRODUKSI', 'MANAGER', 'ADMIN'].includes(role),
        system = all || role === 'SETTING' ? 'OFFLINE' : 'ONLINE';
    const [[setting]] = await items.db.query('SELECT * FROM user_setting WHERE user_id=?', [
        user.user_id,
    ]);
    const [users] = await items.db.query(
        'SELECT user_id,initial FROM users WHERE store_id=? AND is_deleted=0',
        [store]
    );
    const initials = Object.fromEntries(users.map((row) => [row.user_id, row.initial]));
    let categories = [];
    if (role === 'PRODUKSI') {
        const field = (await items.schema.has('users', 'production_sections'))
            ? 'production_sections'
            : 'NULL AS production_sections';
        const [[production]] = await items.db.query(
            `SELECT ${field} FROM users WHERE user_id=? AND store_id=? AND is_deleted=0`,
            [user.user_id, store]
        );
        categories = productionOrderCategories(production?.production_sections ?? null);
    }
    const rows = await items.orders.getFilteredOrders(
            all,
            search,
            store,
            number(setting?.customer_limit),
            start,
            end,
            system,
            categories,
            items.db,
            items.schema
        ),
        payment = {},
        projects = {};
    if (rows.length) {
        const ids = rows.map((row) => row.order_id);
        const [paid] = await items.db.query(
            "SELECT order_id,SUM(CASE WHEN status='DP' THEN nominal ELSE 0 END) AS total_dp,MAX(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) AS is_lunas,MAX(CASE WHEN status='LUNAS' THEN payment_method ELSE NULL END) AS lunas_method,COALESCE(SUM(nominal),0) AS total_paid FROM payment WHERE order_id IN (?) GROUP BY order_id",
            [ids]
        );
        for (const p of paid) payment[p.order_id] = p;
        const [progress] = await items.db.query(
            'SELECT p1.order_id,p1.status,p1.process,p1.user_id FROM projects p1 INNER JOIN (SELECT order_id,MAX(date) AS max_date FROM projects WHERE order_id IN (?) GROUP BY order_id)p2 ON p1.order_id=p2.order_id AND p1.date=p2.max_date',
            [ids]
        );
        for (const p of progress) projects[p.order_id] = p;
    }
    const result = {
        offline: [],
        online: [],
    };
    for (const row of rows) {
        const paid = payment[row.order_id] || {},
            progress = projects[row.order_id] || {};
        Object.assign(row, {
            total_paid: paid.total_paid ?? 0,
            total_dp: paid.total_dp ?? 0,
            is_lunas_status: paid.is_lunas ?? 0,
            lunas_method: paid.lunas_method ?? '',
            is_lunas: Number(row.total) <= Number(paid.total_paid ?? 0),
            project_status: progress.status ?? '',
            project_process: progress.process ?? '',
            project_user: progress.user_id ?? 0,
            project_initial: initials[progress.user_id ?? 0] ?? '',
            op_initial: initials[row.user_id] ?? '-',
        });
        result[row.system === 'ONLINE' ? 'online' : 'offline'].push(row);
    }
    return reply(req, res, true, 'Success', result);
});

async function nomorator(items, system) {
    await items.db.query('SELECT store_id FROM stores WHERE store_id=? FOR UPDATE', [items.store]);
    const [[old]] = await items.db.query(
        'SELECT session,last_nomorator FROM nomorator_sessions WHERE store_id=? AND system=? ORDER BY session DESC LIMIT 1 FOR UPDATE',
        [items.store, system]
    );
    const start = system === 'OFFLINE' ? 100001 : 200001,
        max = system === 'OFFLINE' ? 199999 : 299999,
        session = old ? Number(old.session) + (Number(old.last_nomorator) >= max ? 1 : 0) : 1,
        next = old && Number(old.last_nomorator) < max ? Number(old.last_nomorator) + 1 : start;
    if (!old || Number(old.last_nomorator) >= max)
        await items.db.query(
            'INSERT INTO nomorator_sessions (store_id,system,session,last_nomorator) VALUES (?,?,?,?)',
            [items.store, system, session, next]
        );
    else
        await items.db.query(
            'UPDATE nomorator_sessions SET last_nomorator=? WHERE store_id=? AND system=? AND session=?',
            [next, items.store, system, session]
        );
    return String(next).padStart(6, '0');
}

async function requestData(req, items) {
    const data = OrderRequest.input(req, items.store);
    if (data.order_id <= 0) data.nomorator = await nomorator(items, data.system);
    return data;
}

const create = endpoint(async (req, res) => {
    OrderRequest.validateCreate(req.body);
    const order = await transaction(req, async (items) => {
        const data = await requestData(req, items);
        const [[operator]] = await items.db.query(
            'SELECT user_id FROM users WHERE user_id=? AND store_id=? AND is_deleted=0',
            [data.user_id, items.store]
        );
        if (!operator) throw new BusinessError('Operator tidak valid');
        const id = await items.orders.createOrder(data, items.db);
        await Project.createProject(items.db, {
            ...data,
            order_id: id,
        });
        return id;
    });
    updateStoreCache(req.user.store_id, 'orders');
    return reply(req, res, true, 'Order berhasil ditambahkan', {
        order_id: order,
        id: encrypt(order),
    });
});
const update = endpoint(async (req, res) => {
    await transaction(req, async (items) => {
        const data = await requestData(req, items);
        OrderRequest.validateUpdate(data);
        await items.ownedOrder(data.order_id, true);
        const [[operator]] = await items.db.query(
            'SELECT user_id FROM users WHERE user_id=? AND store_id=? AND is_deleted=0',
            [data.user_id, items.store]
        );
        if (!operator) throw new BusinessError('Operator tidak valid');
        await items.orders.updateOrder(data, items.db);
    });
    updateStoreCache(req.user.store_id, 'orders');
    return reply(req, res, true, 'Berhasil edit order');
});
const fullPrice = asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (!Number(b.product_id) && b.item_type !== 'finishing')
        return reply(req, res, false, 'Product ID tidak valid.');
    try {
        const items = new Items(dbFor(pool), req.user.store_id);
        if (integer(b.order_id) > 0) await items.ownedOrder(integer(b.order_id));
        const item = await items.prepare(b, true);
        return reply(req, res, true, 'Berhasil menghitung harga total', {
            total: item.amount,
            tier_pricing: item.tier_pricing ?? null,
            promotion: item.promotion ?? null,
        });
    } catch (e) {
        if (!e.business) console.error('Order price:', e);
        return reply(
            req,
            res,
            false,
            e.business ? e.message : 'Gagal menghitung harga. Silakan coba lagi.'
        );
    }
});

function notifyItems(store, order) {
    try {
        for (const module of ['orders', 'products', 'finishings']) updateStoreCache(store, module);
        updateOrderTrigger(store, order);
    } catch (e) {
        console.error('Tier cache:', e.code || e.message);
    }
}

const createItem = endpoint(async (req, res) => {
    const result = await transaction(req, (items) => items.save(req.body));
    notifyItems(req.user.store_id, result.order);
    return reply(req, res, true, result.message);
}, 400);
const updateItem = endpoint(async (req, res) => {
    OrderItemRequest.updateId(req.body);
    const result = await transaction(req, (items) => items.save(req.body, true));
    notifyItems(req.user.store_id, result.order);
    return reply(req, res, true, result.message);
}, 400);
const deleteItem = endpoint(async (req, res) => {
    const id = OrderItemRequest.deleteId(req.body);
    const result = await transaction(req, (items) => items.delete(id));
    notifyItems(req.user.store_id, result.order);
    return reply(req, res, true, result.message);
}, 400);
const orderDetail = endpoint(async (req, res, items) => {
    const order = integer(req.query.order_id);
    await items.ownedOrder(order);
    const record = await items.orders.getOrderById(order, items.db),
        raw = await items.orders.getOrderItemsWithDetails(order, items.db, items.schema),
        note = await items.orders.getLatestCustomerNote(order, items.db),
        discounts = {};
    for (const row of raw) if (Number(row.diskon) > 0) discounts[row.judul] = Number(row.diskon);
    const rows = raw.map((row) => ({
        ...row,
        category: row.category ?? '',
        product_name: row.product_name ?? '',
        laser_product_id: row.laser_product_id ?? null,
        laser_material_name: row.laser_material_name ?? null,
    }));
    const described = Tier.describe(rows, integer(req.query.unit_schema));
    return reply(req, res, true, 'Berhasil mengambil data item', {
        order: record,
        total: await items.orders.getOneValue(order, 'total', items.db),
        items: described.map((row) => {
            const unit = String(row.unit_type || '')
                .trim()
                .toLowerCase();
            const size = String(row.size || '').trim();
            const match = size.match(/^(\d+(?:\.\d+)?)(?:\s*(kg|menit|m|cm))?$/i);
            let displaySize = size;
            if (match && ['kg', 'menit', 'm', 'cm'].includes(unit))
                displaySize = `${match[1]} ${unit}`;
            return {
                ...row,
                size_value: size,
                size: displaySize,
            };
        }),
        diskon_per_produk: Object.keys(discounts).length ? discounts : [],
        discounts: await Discount.getByOrder(order, items.store, items.db, items.schema),
        note: note.note ?? '',
    });
});
const deleteDiscount = endpoint(async (req, res) => {
    try {
        await transaction(req, (items) =>
            Discount.delete(
                integer(req.body.order_id),
                integer(req.body.product_id),
                items.store,
                items.db,
                items.schema
            )
        );
    } catch (e) {
        if (e.business) throw e;
        return reply(req, res, false, 'Gagal menghapus diskon.', [], 500);
    }
    updateStoreCache(req.user.store_id, 'orders');
    updateOrderTrigger(req.user.store_id, integer(req.body.order_id));
    return reply(req, res, true, 'Diskon produk berhasil dihapus.');
}, 409);
const createNote = endpoint(async (req, res) => {
    const order = integer(req.body.order_id),
        note = String(req.body.note ?? '').trim();
    if (!order) throw new BusinessError('ID order tidak valid.');
    if (!note) {
        res.end();
        return;
    }
    await transaction(req, async (items) => {
        await items.ownedOrder(order, true);
        const old = await items.orders.getLatestCustomerNote(order, items.db);
        if (old.note_order_id) await items.orders.updateNote(old.note_order_id, note, items.db);
        else await items.orders.createNote(order, note, 'CTM', items.db);
    });
    updateOrderTrigger(req.user.store_id, order);
    return reply(req, res, true, 'Note saved successfully.', {
        note,
    });
});
const createNoteDetail = endpoint(async (req, res) => {
    const order = integer(req.body.order_id),
        note = String(req.body.note ?? '').trim();
    if (!order || !note) {
        res.end();
        return;
    }
    const result = await transaction(req, async (items) => {
        await items.ownedOrder(order, true);
        const old = await items.orders.getNoteOrder(
            {
                order_id: order,
                note_for: 'OP',
            },
            items.db
        );
        if (old?.note_order_id) {
            if (Number(old.session) > 0 && String(req.body.access ?? '').trim() !== 'all')
                return {
                    ok: false,
                    message: 'access',
                    data: [],
                };
            await items.orders.updateNoteAndSession(
                old.note_order_id,
                Number(old.session) + 1,
                note,
                items.db
            );
            return {
                ok: true,
                message: 'Note berhasil diperbarui',
                data: {
                    value: note,
                },
            };
        }
        await items.orders.createNote(order, note, 'OP', items.db);
        return {
            ok: true,
            message: 'Note berhasil ditambahkan',
            data: {
                value: note,
            },
        };
    });
    return reply(req, res, result.ok, result.message, result.data);
});
const updateProject = endpoint(async (req, res) => {
    const ids = OrderRequest.projectIds(req.body);
    await transaction(req, async (items) => {
        for (const id of ids) {
            await items.ownedOrder(integer(id), true);
            await Project.updateProject(items.db, {
                status: await Project.getLastProjectStatusByOrderId(items.db, id),
                process: req.body.status ?? '',
                user_id: integer(req.body.user_id),
                order_id: integer(id),
                date: dateTime(),
            });
        }
    });
    updateStoreCache(req.user.store_id, 'orders');
    return reply(req, res, true, 'Berhasil Update Prosess');
});
const getHistoryNameAndNomor = endpoint(async (req, res, items) => {
    const name = String(req.query.name ?? '');
    return reply(
        req,
        res,
        true,
        name !== '' && Buffer.byteLength(name) < 3
            ? 'Nama terlalu pendek.'
            : 'History retrieved successfully.',
        name !== '' && Buffer.byteLength(name) < 3
            ? []
            : await items.orders.getHistoryNameAndNomor(
                  {
                      name,
                      store_id: items.store,
                  },
                  items.db
              )
    );
});
const triggerOrderUpdate = endpoint(async (req, res, items) => {
    const order = integer(req.body.order_id);
    await items.ownedOrder(order);
    updateStoreCache(items.store, 'products');
    updateStoreCache(items.store, 'orders');
    updateOrderTrigger(items.store, order);
    res.end();
});

const updateMaklun = endpoint(async (req, res, items) => {
    const data = OrderRequest.maklun(req.body);
    const { itemId, order } = data;
    let { target } = data;
    const item = await items.orders.getOrderItem(itemId, items.store, false, items.db);
    if (!item || Number(item.order_id) !== order)
        return reply(req, res, false, 'Item tidak ditemukan pada order dan toko ini.', [], 404);
    if (target === items.store) target = 0;
    if (target) {
        const [[row]] = await items.db.query('SELECT store_id FROM stores WHERE store_id=?', [
            target,
        ]);
        if (!row) return reply(req, res, false, 'Toko tujuan maklun tidak tersedia.', [], 404);
    }
    let result;
    try {
        result = await transaction(req, async (ctx) => {
            const old = await ctx.orders.getOrderItem(itemId, ctx.store, true, ctx.db);
            if (
                !old ||
                Number(old.order_id) !== order ||
                !(await ctx.orders.updateMaklun(
                    {
                        store_id: ctx.store,
                        store_id_maklun: target,
                        order_item_id: itemId,
                        order_id: order,
                    },
                    ctx.db,
                    ctx.schema
                ))
            )
                throw new BusinessError('Maklun gagal diperbarui. Muat ulang order dan coba lagi.');
            const previous = Number(old.maklun);
            return {
                previous,
                notified: await new Notification(ctx.db, ctx.schema).maklunReceived(
                    ctx.store,
                    target,
                    order,
                    itemId,
                    previous
                ),
            };
        });
    } catch (e) {
        return reply(
            req,
            res,
            false,
            e.business ? e.message : 'Maklun gagal disimpan. Coba lagi.',
            [],
            e.business ? 409 : 500
        );
    }
    let message = 'Maklun berhasil diperbarui.';
    try {
        for (const store of new Set([items.store, result.previous, target])) {
            if (store < 1) continue;
            const modules = store === items.store ? ['orders', 'maklun'] : ['maklun'];
            if (result.notified && store === target) modules.push('notifications');
            updateStoreCache(store, modules);
        }
        updateOrderTrigger(items.store, order);
    } catch {
        message = 'Maklun sudah tersimpan, tetapi cache belum diperbarui. Muat ulang data order.';
    }
    return reply(req, res, true, message);
});
const updateMaklunProcess = endpoint(async (req, res, items) => {
    const { itemId, status } = OrderRequest.maklunProcess(req.body);
    if (!(await items.schema.has('order_items', 'maklun_process')))
        return reply(
            req,
            res,
            false,
            'Proses maklun belum disiapkan. Jalankan SQL maklun_process.sql terlebih dahulu.',
            [],
            409
        );
    let saved;
    try {
        saved = await transaction(req, async (ctx) => {
            const [[item]] = await ctx.db.query(
                'SELECT oi.order_item_id,oi.order_id,oi.maklun_process,o.store_id FROM order_items oi JOIN orders o ON o.order_id=oi.order_id AND o.store_id=oi.store_id WHERE oi.order_item_id=? AND oi.maklun=? FOR UPDATE',
                [itemId, ctx.store]
            );
            if (!item) return null;
            await ctx.db.query(
                'UPDATE order_items SET maklun_process=? WHERE order_item_id=? AND maklun=?',
                [status, itemId, ctx.store]
            );
            const notified = await new Notification(ctx.db, ctx.schema).maklunProcessUpdated(
                Number(item.store_id),
                ctx.store,
                Number(item.order_id),
                itemId,
                item.maklun_process,
                status
            );
            return {
                item,
                notified,
            };
        });
    } catch {
        return reply(req, res, false, 'Proses maklun gagal disimpan. Coba lagi.', [], 500);
    }
    if (!saved)
        return reply(
            req,
            res,
            false,
            'Item maklun tidak tersedia untuk toko ini. Muat ulang laporan.',
            [],
            404
        );
    let message = 'Proses maklun berhasil diperbarui.';
    try {
        const modules = ['orders', 'maklun'];
        if (saved.notified) modules.push('notifications');
        updateStoreCache(saved.item.store_id, modules);
        updateStoreCache(items.store, 'maklun');
        updateOrderTrigger(saved.item.store_id, saved.item.order_id);
    } catch {
        message =
            'Proses maklun sudah tersimpan, tetapi cache belum diperbarui. Muat ulang data order.';
    }
    return reply(req, res, true, message, {
        order_item_id: itemId,
        maklun_process: status,
    });
});
module.exports = {
    index,
    create,
    update,
    fullPrice,
    createItem,
    updateItem,
    deleteItem,
    orderDetail,
    deleteDiscount,
    createNote,
    createNoteDetail,
    updateProject,
    getHistoryNameAndNomor,
    triggerOrderUpdate,
    updateMaklun,
    updateMaklunProcess,
};
