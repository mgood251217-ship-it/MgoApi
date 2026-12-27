const Order = require('../../models/center/Order');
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

const { success } = require('../../utils/response');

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

const OrderController = {
    async index(req, res) {
        const input = Input.interval(req.query),
            data = await transaction(async (db) => {
                const stores = await Stores.visible(req.administrator.access),
                    store =
                        req.query.store_id != null && req.query.store_id !== ''
                            ? Input.id(req.query.store_id)
                            : (stores[0]?.store_id ?? null);
                if (store) await Stores.authorize(store, req.administrator.administrator_id);
                const result = store ? await Order.listing(store, input) : { orders: [], total: 0 };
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
    },
    async overview(req, res) {
        const data = await transaction(async (db) => {
            const items = Items.create(db, req.centerStore),
                order = Request.order(req);
            await items.ownedOrder(order);
            const payments = await Payments.rows(order, req.centerStore);
            return {
                order: await items.orders.getOrderById(order, db),
                payments,
                totalPaid: moneyDecimal(
                    payments.reduce((sum, row) => sum + moneyCents(row.nominal), 0n)
                ),
                categories: await Products.categories(req.centerStore),
                maklunStores: (await Stores.visible('ALL')).map(({ store_id, name }) => ({
                    store_id,
                    name,
                })),
            };
        }, true);
        return success(res, data);
    },
    async delete(req, res) {
        const order = Request.order(req),
            store = req.centerStore,
            information = Input.text(req.body.keterangan_hapus);
        const notified = await transaction(async (db) => {
            await Stores.authorize(store, req.administrator.administrator_id, true);
            const items = Items.create(db, store),
                row = await items.ownedOrder(order, true);
            const dates = await Order.paymentDates(order, store, db);
            await Order.clearDependencies(order, db);
            await Activity.record(
                store,
                'ORDER_DELETE',
                {},
                information,
                order,
                req.administrator.administrator_id,
                db
            );
            await items.orders.archiveOrder(
                row,
                req.administrator.administrator_id,
                dateTime(),
                db
            );
            await Order.archiveItems(order, store, db);
            await items.orders.deleteOrderAndItems(order, db);
            if (dates.length)
                for (const date of new Set([...dates, dateTime().slice(0, 10)]))
                    await refreshFinance(Finance, store, date, db);
            return Notification.create(db, items.schema).centerChanged(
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
    },
    async clear(req, res) {
        const order = Request.order(req),
            store = req.centerStore;
        await transaction(async (db) => {
            await Stores.authorize(store, req.administrator.administrator_id, true);
            const items = Items.create(db, store);
            await items.ownedOrder(order, true);
            const rows = await Order.items(order, store);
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
                        await Order.restoreFinishing(
                            entry.finishing_id,
                            store,
                            entry.qty * Number(row.quantity)
                        );
                } else await items.tiers.adjustStock(store, row, null);
            }
            await Order.clearItems(order, store);
        });
        return success(
            res,
            {
                cache_updated: publish([store], ['orders', 'products', 'finishings'], order),
            },
            'Semua item dalam order berhasil dikosongkan.'
        );
    },
    async note(req, res) {
        const data = await transaction(async (db) => {
            const items = Items.create(db, req.centerStore),
                order = Request.order(req);
            await items.ownedOrder(order);
            return await items.orders.getLatestCustomerNote(order, db);
        }, true);
        return success(res, data, 'Note');
    },
    async detail(req, res, next) {
        return delegate('orderDetail')(req, res, next);
    },
    async price(req, res, next) {
        return delegate('fullPrice')(req, res, next);
    },
    async createItem(req, res, next) {
        return delegate('createItem')(req, res, next);
    },
    async updateItem(req, res, next) {
        return delegate('updateItem')(req, res, next);
    },
    async deleteItem(req, res, next) {
        return delegate('deleteItem')(req, res, next);
    },
    async deleteDiscount(req, res, next) {
        return delegate('deleteDiscount')(req, res, next);
    },
    async maklun(req, res, next) {
        return delegate('updateMaklun')(req, res, next);
    },
    async saveNote(req, res, next) {
        return delegate('createNote')(req, res, next);
    },
};

module.exports = OrderController;
