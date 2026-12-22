const BusinessError = require('../utils/BusinessError');
const { dateTime, integer } = require('../utils/orderValues');
const { validateDateRange } = require('../utils/dateRange');

const str = (value) =>
    value == null ? '' : typeof value === 'boolean' ? (value ? '1' : '') : String(value);

function scalar(body, key, fallback = null) {
    const value = Object.hasOwn(body, key) ? body[key] : fallback;
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value))
        throw new BusinessError('Data ' + key + ' tidak valid.');
    return value;
}

function list(body, key) {
    let value = body[key] ?? [];
    if (!Array.isArray(value)) value = value === '' ? [] : str(value).split(',');
    if (
        value.some(
            (item) => item === null || !['string', 'number', 'boolean'].includes(typeof item)
        )
    )
        throw new BusinessError('Data ' + key + ' tidak valid.');
    return value;
}

function id(value, max, message) {
    const text = str(value).trim();
    if (typeof value === 'boolean' || !/^\+?(?:0|[1-9]\d*)$/.test(text) || Number(text) > max)
        throw new BusinessError(message);
    return Number(text);
}

function validate(body, store) {
    if (!body || typeof body !== 'object' || Array.isArray(body))
        throw new BusinessError('Data kegagalan tidak valid.');
    const date = str(scalar(body, 'date', '')).trim();
    if (date && Number.isNaN(new Date(date).getTime()))
        throw new BusinessError('Tanggal kegagalan tidak valid.');
    const data = {
        store_id: store,
        user_id_fail: integer(scalar(body, 'user_id', 0)),
        product_id: integer(scalar(body, 'product_id', 0)),
        machine_id: integer(scalar(body, 'machine_id', 0)),
        quantity: integer(scalar(body, 'quantity', 1)),
        date: date ? dateTime(date).slice(0, 10) : dateTime().slice(0, 10),
    };
    for (const key of [
        'judul',
        'nomorator',
        'customer_name',
        'loss_burden',
        'info',
        'failure_cause_other',
    ])
        data[key] = str(scalar(body, key, '')).trim();
    data.loss_burden = data.loss_burden.toUpperCase();
    const variant = scalar(body, 'product_variant_id', 0);
    data.product_variant_id = id(
        variant === '' || variant === null ? 0 : variant,
        2147483647,
        'Varian produk tidak valid.'
    );
    data.size = str(scalar(body, 'size', '-')).trim();
    data.finishing_str = str(scalar(body, 'finishing', '-')).trim();
    for (const key of ['panjang', 'lebar', 'kiloan', 'waktu']) {
        const value = scalar(body, key, 0);
        data[key] = parseFloat(str(value)) || 0;
        if (!Number.isFinite(data[key]) || data[key] < 0)
            throw new BusinessError('Ukuran, berat, dan waktu harus berupa angka positif.');
    }
    for (const key of ['failure_design', 'failure_print', 'failure_finishing', 'failure_cause'])
        data[key] = list(body, key).map(str).join(',');
    data.failure_cause_other = [
        ...new Set(
            [data.failure_cause.trim(), data.failure_cause_other].filter((value) => value !== '')
        ),
    ].join('; ');
    data.failure_reason_ids = [
        ...new Set(
            list(body, 'failure_reason_ids').map((value) => {
                const result = id(value, 4294967295, 'ID alasan kegagalan tidak valid.');
                if (result < 1) throw new BusinessError('ID alasan kegagalan tidak valid.');
                return result;
            })
        ),
    ];
    return data;
}

function validateCreate(body, store) {
    const data = validate(body, store);
    if (data.user_id_fail <= 0) throw new BusinessError('Pilih operator kegagalan.');
    if (!['KANTOR', 'OPERATOR'].includes(data.loss_burden))
        throw new BusinessError('Pilih beban kerugian yang valid.');
    if (data.product_id <= 0 || data.quantity <= 0)
        throw new BusinessError('Pilih produk dan isi jumlah lebih dari 0.');
    return data;
}
function info(body, store) {
    return { failure_id: integer(body.failure_id), info: str(body.info).trim(), store_id: store };
}
function interval(query) {
    const today = dateTime().slice(0, 10),
        start = str(query.start_date).trim() || today,
        end = str(query.end_date).trim() || today;
    validateDateRange(start, end);
    return {
        start,
        end,
    };
}

module.exports = { validateCreate, info, interval };
