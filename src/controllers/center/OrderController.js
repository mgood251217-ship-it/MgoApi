const Model = require('../../models/center/Order');
const Stores = require('../../models/center/Store');
const Payments = require('../../models/center/Payment');
const Products = require('../../models/center/Product');
const { moneyCents, moneyDecimal } = require('../../utils/money');
const Activity = require('../../models/center/Activity');
const Finance = require('../../models/Finance');
const { refreshFinance } = require('../FinanceRefreshController');
const Items = require('../OrderItemController');
const AppOrder = require('../OrderController');
const Notification = require('../NotificationController');
const Input = require('../../requests/center/ManagementRequest');
const Request = require('../../requests/center/OrderRequest');
const { dateTime } = require('../../utils/orderValues');
const transaction = require('../../utils/centerTransaction');
const publish = require('../../utils/centerCache');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');

const index = asyncHandler(async (req, res) => {
    const input = Input.interval(req.query),
        data = await transaction(async (db) => {
            const stores = await new Stores(db).visible(req.administrator.access),
                store =
                    req.query.store_id != null && req.query.store_id !== ''
                        ? Input.id(req.query.store_id)
                        : (stores[0]?.store_id ?? null);
            if (store) await new Stores(db).authorize(store, req.administrator.administrator_id);
            const result = store
                ? await new Model(db).listing(store, input)
                : { orders: [], total: 0 };
            const payments = new Map((result.payments || []).map((row) => [row.order_id, row])),
                projects = new Map((result.projects || []).map((row) => [row.order_id, row])),
                users = new Map((result.users || []).map((row) => [row.user_id, row.initial]));
            for (const row of result.orders) {
                const pay = payments.get(row.order_id) || {},
                    project = projects.get(row.order_id) || {};
                Object.assign(row, {
                    total_paid: Number(pay.total_paid || 0),
                    total_dp: Number(pay.total_dp || 0),
                    is_lunas_status: pay.is_lunas ?? 0,
                    lunas_method: pay.lunas_method ?? '',
                    is_lunas:
                        Number(row.total) <= Number(pay.total_paid || 0) ||
                        Number(pay.is_lunas) === 1,
                    project_status: project.status ?? '-',
                    project_process: project.process ?? '',
                    project_user: project.user_id ?? 0,
                    project_initial: users.get(project.user_id) || '',
                    op_initial: users.get(row.user_id) || '-',
                });
            }
            return {
                stores,
                current_store_id: store,
                orders: result.orders,
                current_page: input.page,
                total_pages: Math.ceil(result.total / input.limit),
                total_items: result.total,
                search: input.search,
                limit: input.limit,
                start_date: input.start,
                end_date: input.end,
            };
        }, true);
    return success(res, data);
});
const overview = asyncHandler(async (req, res) => {
    const data = await transaction(async (db) => {
        const items = new Items(db, req.centerStore),
            order = Request.order(req);
        await items.ownedOrder(order);
        const payments = await new Payments(db).rows(order, req.centerStore);
        return {
            order: await items.orders.getOrderById(order, db),
            payments,
            totalPaid: moneyDecimal(
                payments.reduce((sum, row) => sum + moneyCents(row.nominal), 0n)
            ),
            categories: await new Products(db).categories(req.centerStore),
            maklunStores: (await new Stores(db).visible('ALL')).map(({ store_id, name }) => ({
                store_id,
                name,
            })),
        };
    }, true);
    return success(res, data);
});
function delegate(method) {
    return (req, res, next) => {
        req.user = {
            store_id: req.centerStore,
            role: 'ADMIN',
            administrator_id: req.administrator.administrator_id,
        };
        if (req.params.orderId) {
            const order = Request.order(req);
            req.query.order_id = String(order);
            req.body = { ...req.body, order_id: order };
        }
        if (req.params.id) req.body = { ...req.body, order_item_id: Request.item(req) };
        req.query.unit_schema ??= '4';
        return AppOrder[method](req, res, next);
    };
}
const note = asyncHandler(async (req, res) => {
    const data = await transaction(async (db) => {
        const items = new Items(db, req.centerStore),
            order = Request.order(req);
        await items.ownedOrder(order);
        return await items.orders.getLatestCustomerNote(order, db);
    }, true);
    return success(res, data, 'Note');
});
const deleteOrder = asyncHandler(async (req, res) => {
    const order = Request.order(req),
        store = req.centerStore,
        information = Input.text(req.body.keterangan_hapus);
    const notified = await transaction(async (db) => {
        await new Stores(db).authorize(store, req.administrator.administrator_id, true);
        const items = new Items(db, store),
            row = await items.ownedOrder(order, true),
            model = new Model(db);
        const dates = await model.paymentDates(order, store);
        await model.clearDependencies(order);
        await new Activity(db).record(
            store,
            'ORDER_DELETE',
            {},
            information,
            order,
            req.administrator.administrator_id
        );
        await items.orders.archiveOrder(
            row,
            req.administrator.administrator_id,
            dateTime(),
            db
        );
        await model.archiveItems(order, store);
        await items.orders.deleteOrderAndItems(order, db);
        if (dates.length)
            for (const date of new Set([...dates, dateTime().slice(0, 10)]))
                await refreshFinance(Finance.forConnection(db), store, date);
        return new Notification(db, items.schema).centerChanged(
            'ORDER_DELETE',
            store,
            req.administrator.administrator_id,
            { information },
            order
        );
    });
    const modules = ['orders', 'activities', 'payments', 'finance'];
    if (notified) modules.push('notifications');
    return success(
        res,
        { cache_updated: publish([store], modules, order) },
        'Order berhasil dihapus'
    );
});
const clear = asyncHandler(async (req, res) => {
    const order = Request.order(req),
        store = req.centerStore;
    await transaction(async (db) => {
        await new Stores(db).authorize(store, req.administrator.administrator_id, true);
        const items = new Items(db, store);
        await items.ownedOrder(order, true);
        const model = new Model(db);
        const rows = await model.items(order, store);
        for (const row of rows) {
            if (
                !row.tier_price_data &&
                !(await items.tiers.model.getProduct(store, row.product_id))
            ) {
                const size = String(row.size).match(/([\d.]+)x([\d.]+)/),
                    pack = !!row.product_finishing_price_id;
                const finishing = await items.finishingData(
                    row.finishing,
                    pack ? 0 : Number(size?.[1] || 0),
                    pack ? 0 : Number(size?.[2] || 0)
                );
                for (const entry of finishing.stocks)
                    await model.restoreFinishing(
                        entry.finishing_id,
                        store,
                        entry.qty * Number(row.quantity)
                    );
            } else await items.tiers.adjustStock(store, row, null);
        }
        await model.clearItems(order, store);
    });
    return success(
        res,
        { cache_updated: publish([store], ['orders', 'products', 'finishings'], order) },
        'Semua item dalam order berhasil dikosongkan.'
    );
});
module.exports = {
    index,
    overview,
    delete: deleteOrder,
    clear,
    note,
    detail: delegate('orderDetail'),
    price: delegate('fullPrice'),
    createItem: delegate('createItem'),
    updateItem: delegate('updateItem'),
    deleteItem: delegate('deleteItem'),
    deleteDiscount: delegate('deleteDiscount'),
    maklun: delegate('updateMaklun'),
    saveNote: delegate('createNote'),
};
