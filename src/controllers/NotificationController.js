const NotificationRequest = require('../requests/NotificationRequest');
const Notification = require('../models/Notification');
const BusinessError = require('../utils/BusinessError');
const { updateStoreCache } = require('../utils/cacheHelpers');

function fail(message, status = 400) {
    const error = new BusinessError(message);
    error.status = status;
    throw error;
}

const formatMoney = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});
const formatQuantity = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 });

const money = (value) => 'Rp ' + formatMoney.format(Number(value) || 0).replace(/,00$/, '');

const timestamp = (value) => (value ? String(value).replace(' ', 'T') + '+07:00' : null);

class NotificationController {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
        this.model = Notification;
    }

    async maklunReceived(source, destination, order, item, previous) {
        if (
            !destination ||
            destination === source ||
            destination === previous ||
            !(await this.model.isAvailable(this.db, this.schema))
        )
            return false;
        await this.model.create('MAKLUN_IN', destination, source, order, item, null, this.db);
        return true;
    }

    async maklunFileUploaded(source, destination, order, fileName) {
        if (
            !destination ||
            destination === source ||
            !(await this.model.isAvailable(this.db, this.schema)) ||
            !(await this.model.getType('MAKLUN_FILE', this.db))
        )
            return false;
        await this.model.create(
            'MAKLUN_FILE',
            destination,
            source,
            order,
            null,
            {
                file_name: String(fileName || 'File Maklun'),
            },
            this.db
        );
        return true;
    }

    async stockTransferReceived(source, destination, item, quantity) {
        if (
            !destination ||
            destination === source ||
            !(await this.model.isAvailable(this.db, this.schema)) ||
            !(await this.model.getType('STOCK_TRANSFER_IN', this.db))
        )
            return false;
        await this.model.create(
            'STOCK_TRANSFER_IN',
            destination,
            source,
            null,
            null,
            {
                category: item.category_name || item.cat_name || '',
                product: item.name,
                variant: item.variant || '',
                quantity,
                unit: item.unit_type,
            },
            this.db
        );
        return true;
    }

    processLabel(value) {
        const text = String(value || '').trim();
        return (
            {
                BELUM: 'Belum diproses',
                DIPROSES: 'Diproses',
                SELESAI: 'Selesai',
            }[text.toUpperCase()] || text
        );
    }

    async maklunProcessUpdated(source, destination, order, item, before, after) {
        const process = this.processLabel(after),
            previous = this.processLabel(before);
        if (
            source === destination ||
            previous.replace(/\s+/gu, ' ').toLowerCase() ===
                process.replace(/\s+/gu, ' ').toLowerCase()
        )
            return false;
        if (
            !(await this.model.isAvailable(this.db, this.schema)) ||
            !(await this.model.getType('MAKLUN_PROCESS', this.db))
        )
            return false;
        await this.model.create(
            'MAKLUN_PROCESS',
            source,
            destination,
            order,
            item,
            {
                process,
            },
            this.db
        );
        return true;
    }

    async centerChanged(code, store, administrator, data = {}, order = null) {
        if (
            ![
                'ORDER_DELETE',
                'PAYMENT_UPDATE',
                'PAYMENT_DELETE',
                'USER_CREATE',
                'USER_MOVE',
                'STORE_UPDATE',
                'PRODUCT_CREATE',
            ].includes(code)
        )
            fail('Jenis notifikasi Center tidak valid.');
        if (!(Number(store) > 0) || !(Number(administrator) > 0))
            fail('Tujuan atau administrator notifikasi tidak valid.');
        if (
            !(await this.model.isAvailable(this.db, this.schema)) ||
            !(await this.model.getType(code, this.db))
        )
            return false;
        await this.model.create(
            code,
            Number(store),
            null,
            order,
            null,
            {
                ...data,
                administrator_id: Number(administrator),
            },
            this.db
        );
        return true;
    }

    centerDetails(data) {
        const labels = {
            nominal: 'Nominal',
            payment_method: 'Metode pembayaran',
            date: 'Tanggal pembayaran',
        };
        return Object.entries(data.changes || {})
            .filter(([key, change]) => labels[key] && change && typeof change === 'object')
            .map(
                ([key, change]) =>
                    labels[key] +
                    ': ' +
                    ['before', 'after']
                        .map((side) =>
                            key === 'nominal'
                                ? money(change[side] ?? '-')
                                : String(change[side] ?? '-')
                        )
                        .join(' => ')
            )
            .join('; ');
    }

    describe(row, context) {
        const data = Notification.parseData(row.data);
        let values = Object.fromEntries(
            Object.entries(data).filter(([, value]) =>
                ['string', 'number', 'boolean'].includes(typeof value)
            )
        );
        const maklun = ['MAKLUN_IN', 'MAKLUN_PROCESS'].includes(row.code),
            maklunFile = row.code === 'MAKLUN_FILE';
        if (maklunFile)
            values = {
                source_store: row.source_store || '#' + row.source_store_id,
                file_name: data.file_name || 'File Maklun',
                nomorator: row.nomorator || '#' + row.order_id,
            };
        else if (maklun)
            values = {
                source_store: row.source_store || '#' + row.source_store_id,
                product: row.product_name || 'item #' + row.order_item_id,
                quantity: row.quantity === null ? '-' : formatQuantity.format(Number(row.quantity)),
                nomorator: row.nomorator || '#' + row.order_id,
                process: this.processLabel(values.process),
            };
        else if (row.code === 'STOCK_TRANSFER_IN')
            values = {
                source_store: row.source_store || '#' + row.source_store_id,
                category: values.category || 'Tanpa kategori',
                product: values.product || 'Barang',
                variant: values.variant ? ' (' + values.variant + ')' : '',
                quantity: formatQuantity.format(Number(values.quantity) || 0),
                unit: values.unit || '',
            };
        if (data.administrator_id != null) {
            for (const key of ['administrator', 'user', 'product', 'from_store', 'to_store']) {
                const id = Number(data[key + '_id']) || 0;
                values[key] = context[key]?.[id] ?? '#' + id;
            }
            values.nomorator =
                context.order?.[row.store_id + ':' + row.order_id] ?? '#' + row.order_id;
            values.nominal = money(data.nominal ?? 0);
            values.details = this.centerDetails(data);
        }
        let message = row.message_template.replace(/\{([^{}]+)\}/g, (placeholder, key) =>
            Object.hasOwn(values, key)
                ? String(values[key] === true ? 1 : values[key] === false ? '' : values[key])
                : placeholder
        );
        if (typeof data.information === 'string' && data.information && data.information !== '0')
            message += '\nKeterangan: ' + data.information;
        return {
            id: Number(row.id),
            code: row.code,
            title: row.title,
            message,
            created_at: timestamp(row.created_at),
            read_at: timestamp(row.read_at),
            order_date: row.order_date ? row.order_date.slice(0, 10) : null,
            active: (maklun || maklunFile) && Boolean(Number(row.active)),
        };
    }

    async index(store, query) {
        NotificationRequest.store(store, query.expected_store_id ?? store);
        if (!(await this.model.isAvailable(this.db, this.schema)))
            return {
                available: false,
                items: [],
                unread_count: 0,
                latest_id: 0,
                next_cursor: null,
            };
        const before = NotificationRequest.beforeId(query);
        const rows = await this.model.listing(store, before, 30, this.db),
            more = rows.length > 30;
        const page = rows.slice(0, 30),
            context = await this.model.centerContext(page, this.db);
        return {
            ...(await this.model.summary(store, this.db)),
            available: true,
            items: page.map((row) => this.describe(row, context)),
            next_cursor: more ? Number(page.at(-1).id) : null,
        };
    }

    async read(store, body) {
        const { all, id } = NotificationRequest.read(store, body);
        if (!(await this.model.isAvailable(this.db, this.schema)))
            fail('Notifikasi belum tersedia.', 409);
        if (!(await this.model.markRead(store, id, all, this.db)))
            fail('Notifikasi tidak tersedia untuk toko ini.', 404);
        try {
            updateStoreCache(store, 'notifications');
        } catch (error) {
            console.error('Notification cache:', error.code || error.name);
        }
        return this.model.summary(store, this.db);
    }
}

module.exports = NotificationController;
