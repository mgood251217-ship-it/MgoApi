const { integer, dateTime } = require('../utils/orderValues');
const BusinessError = require('../utils/BusinessError');

function input(req, store) {
    const b = req.body,
        order = integer(b.order_id),
        system = ['OFFLINE', 'ONLINE'].includes(b.system) ? b.system : 'OFFLINE';
    return {
        order_id: order,
        store_id: store,
        user_id: b.user_id ?? 0,
        system,
        nomorator: order > 0 ? String(b.nomorator ?? '').trim() : null,
        customer_name: String(b.customer_name ?? '').trim(),
        nomor: String(b.nomor ?? '').trim(),
        total: 0,
        deadline: b.deadline ? dateTime(b.deadline) : null,
        date: String(b.date ?? dateTime()).trim(),
    };
}

function validateCreate(body) {
    if (
        dateTime(body.deadline || 0).slice(0, 10) < dateTime().slice(0, 10) ||
        body.customer_name === '' ||
        body.customer_name == null ||
        !Number(body.user_id)
    )
        throw new BusinessError('Validasi gagal. Data tidak lengkap atau deadline tidak valid.');
}
function validateUpdate(data) {
    if (!data.order_id || data.user_id === 0 || !data.customer_name || data.customer_name === '0')
        throw new BusinessError('Data tidak lengkap');
}

const validId = (value, min = 1) => {
    if (
        !['string', 'number'].includes(typeof value) ||
        !new RegExp(min === 0 ? '^(0|[1-9][0-9]*)$' : '^[1-9][0-9]*$').test(String(value).trim())
    )
        return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id >= min ? id : null;
};

function projectIds(body) {
    let ids = body.order_id || [];
    if (!Array.isArray(ids)) ids = String(ids).split(',');
    return ids;
}

function maklun(body) {
    const itemId = validId(body.order_item_id),
        order = validId(body.order_id);
    const target = validId(body.store_id ?? body.store_id_maklun, 0);
    if (!itemId || !order || target === null) {
        const error = new BusinessError('Pilih item, order, dan toko tujuan maklun dengan benar.');
        error.status = 400;
        throw error;
    }
    return { itemId, order, target };
}
function maklunProcess(body) {
    const itemId = validId(body.order_item_id),
        status = typeof body.status === 'string' ? body.status.trim() : '';
    if (!itemId || Array.from(status).length < 1 || Array.from(status).length > 255) {
        const error = new BusinessError('Pilih item dan isi proses maklun, maksimal 255 karakter.');
        error.status = 400;
        throw error;
    }
    return { itemId, status };
}
module.exports = { input, validateCreate, validateUpdate, projectIds, maklun, maklunProcess };
