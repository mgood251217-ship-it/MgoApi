const FailureRequest = require('../requests/FailureRequest');
const Failure = require('../models/Failure');
const Reasons = require('./FailureReasonController');
const OrderItem = require('./OrderItemController');
const Tier = require('./ProductPriceTierController');
const Package = require('./ProductFinishingPriceController');
const Laser = require('./ProductLaserConversionController');
const BusinessError = require('../utils/BusinessError');
const { integer, number } = require('../utils/orderValues');
const { tracksStock, productUnitType } = require('../utils/productStock');
const { updateStoreCache, sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const transaction = require('../utils/transaction');
const { success, error } = require('../utils/response');

function parseSize(product, size) {
    const m = String(size).match(/^([\d.]+)[xX]([\d.]+)$/);
    let weight = 0;
    if (Tier.isWeightMaterial(product)) {
        weight = Tier.weightFromSize(size);
        if (!weight) {
            const kg = String(size).match(/^([\d.]+)(?:\s|$)/);
            if (kg) weight = number(kg[1]);
        }
    }
    return {
        length: m ? number(m[1]) : 0,
        width: m ? number(m[2]) : 0,
        time: Tier.timeFromSize(size),
        weight,
    };
}

function failurePricing(ctx, product, finishing, qty, length, width, time, weight, size) {
    const category = String(product.category || '')
            .trim()
            .toUpperCase(),
        name = String(product.name || '')
            .trim()
            .toUpperCase(),
        apparel =
            category === 'TEKSTIL' ||
            (category === 'DTF' && name.includes('KAOS') && productUnitType(product) === 'PCS'),
        sizeLevel = apparel
            ? {
                  XL: 1,
                  '2XL': 2,
                  '3XL': 3,
                  '4XL': 4,
                  '5XL': 5,
              }[
                  String(size || '')
                      .trim()
                      .toUpperCase()
              ] || 0
            : 0,
        pricing = ctx.items.calculate(
            product,
            Number(product.failed_price),
            finishing,
            qty,
            length,
            width,
            time,
            weight,
            sizeLevel ? '' : size
        );
    if (sizeLevel) {
        const surcharge = sizeLevel * 7000;
        pricing.unit += surcharge;
        pricing.amount += surcharge * qty;
        pricing.size = size;
    }
    return pricing;
}

async function prepare(ctx, product, data) {
    let { length, width, time, weight } = parseSize(product, data.size),
        size = data.size;
    length = data.panjang || length;
    width = data.lebar || width;
    time = data.waktu || time;
    weight = data.kiloan || weight;
    if (length > 0 && width > 0) size = length + 'x' + width;
    else if (weight > 0) size = weight + ' KG';
    const aneka =
        String(product.category || '')
            .trim()
            .toUpperCase() === 'ANEKA CETAK' &&
        !Tier.usesTime(product) &&
        !Tier.isWeightMaterial(product);
    let pack = null;
    if (aneka) {
        length = width = weight = time = 0;
        size = Laser.normalizeSize(data.size) || '-';
    } else {
        pack = await Package.create(ctx.db).resolve(
            ctx.store,
            data.product_id,
            data.finishing_str,
            length,
            width
        );
        if (pack) {
            weight = time = 0;
            if (!Number(pack.requires_size)) {
                length = width = 0;
                size = '-';
            }
        }
    }
    const ids = Laser.finishingIds(data.finishing_str),
        finishings = await ctx.model.finishings(ids, ctx.store, true);
    if (finishings.length !== ids.length)
        throw new BusinessError('Finishing tidak ditemukan di toko ini.');
    let price = 0;
    const stocks = [],
        usage = length > 0 && width > 0 && !pack ? length * width : 1;
    for (const finishing of finishings) {
        price += Number(finishing.failed_price);
        if (!tracksStock(finishing)) continue;
        const quantity = usage * data.quantity;
        if (Number(finishing.stock) < quantity)
            throw new BusinessError('Stok finishing tidak mencukupi.');
        stocks.push({
            id: finishing.finishing_id,
            quantity,
        });
    }
    const pricing = failurePricing(
        ctx,
        product,
        price,
        data.quantity,
        length,
        width,
        time,
        weight,
        size
    );
    return {
        size: pricing.size,
        finishing_str: ids.length ? ids.join(',') : '-',
        stock: ctx.items.requiredStock(product, data.quantity, length, width, weight, !!pack),
        finishing_stocks: stocks,
    };
}

function headers(req, res) {
    try {
        sendMgoNotificationHeaders(res, req.user.store_id);
    } catch (error) {
        console.error('Failure headers:', error.code || error.name);
    }
}

const endpoint =
    (handler, write = false) =>
    async (req, res) => {
        try {
            const store = Number(req.user.store_id),
                result = await transaction(
                    async (db) => {
                        const ctx = {
                            db,
                            store,
                            model: Failure,
                            reasons: Reasons,
                            items: OrderItem.create(db, store),
                        };
                        return handler(req, ctx);
                    },
                    { readOnly: !write }
                );
            if (result.modules)
                try {
                    for (const name of result.modules) updateStoreCache(store, name);
                } catch (error) {
                    console.error('Failure cache:', error.code || error.name);
                    result.message =
                        'Kegagalan tersimpan. Cache belum berhasil diperbarui, muat ulang data.';
                }
            headers(req, res);
            return result.raw || (result.success ?? true)
                ? success(res, result.data, result.raw ? 'Success' : result.message)
                : error(res, result.message, 200, result.data ?? []);
        } catch (failure) {
            headers(req, res);
            if (!failure.business) console.error('Failure:', failure.code || failure.name);
            return error(
                res,
                failure.business ? failure.message : 'Gagal menyimpan kegagalan.',
                failure.business ? 400 : 500,
                []
            );
        }
    };

async function prepareFailureItems(ctx, items) {
    const products = new Map(
        (
            await ctx.model.products(
                [...new Set(items.map((row) => row.product_id).filter(Boolean))],
                ctx.store,
                false
            )
        ).map((row) => [row.product_id, row])
    );
    const variants = new Map(
        (
            await ctx.model.failureVariants(
                [...new Set(items.map((row) => row.product_variant_id).filter(Boolean))],
                ctx.store
            )
        ).map((row) => [row.id, row])
    );
    const finishings = new Map(
        (
            await ctx.model.finishings(
                [...new Set(items.flatMap((row) => Laser.finishingIds(row.finishing || '')))],
                ctx.store,
                false
            )
        ).map((row) => [row.finishing_id, row])
    );
    for (const item of items) {
        const selected = Laser.finishingIds(item.finishing || '')
                .map((id) => finishings.get(id))
                .filter(Boolean),
            original = products.get(item.product_id);
        let product = original ? { ...original } : null,
            variant = variants.get(Number(item.product_variant_id));
        if (variant && Number(variant.product_id) !== Number(item.product_id)) variant = null;
        if (product && variant?.failed_price != null)
            product.failed_price = variant.failed_price;
        item.failed_price = product ? Number(product.failed_price) || 0 : 0;
        item.variant = Number(item.product_variant_id)
            ? {
                  id: Number(item.product_variant_id),
                  label: variant
                      ? Object.values(JSON.parse(variant.options_json)).join(' / ')
                      : 'Varian tidak tersedia (#' + Number(item.product_variant_id) + ')',
              }
            : null;
        item.finishing_names_str = selected.length
            ? selected.map((row) => row.name).join(', ')
            : '-';
        const date = new Date(String(item.date).slice(0, 10) + 'T00:00:00Z');
        item.formatted_date =
            String(date.getUTCDate()).padStart(2, '0') +
            ' ' +
            ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][date.getUTCMonth()] +
            ' ' +
            date.getUTCFullYear();
        const size = product ? parseSize(product, item.size) : {};
        item.total_loss = product
            ? failurePricing(
                  ctx,
                  product,
                  selected.reduce((sum, row) => sum + Number(row.failed_price), 0),
                  integer(item.quantity),
                  size.length,
                  size.width,
                  size.time,
                  size.weight,
                  item.size
              ).amount
            : 0;
        const labels = {
            failure_design: 'Desain',
            failure_print: 'Cetak',
            failure_finishing: 'Finishing',
            failure_cause: 'Penyebab',
            failure_cause_other: 'Lainnya',
        };
        const details = [];
        for (const [field, label] of Object.entries(labels))
            if (item[field] && item[field] !== '0')
                details.push(
                    label +
                        ': ' +
                        String(item[field])
                            .replace(/&/g, '&amp;')
                            .replace(/</g, '&lt;')
                            .replace(/>/g, '&gt;')
                            .replace(/"/g, '&quot;')
                            .replace(/'/g, '&#039;')
                );
        item.detail_gagal = details.length ? details.join('<br>') : '-';
    }
    return items;
}

const FailureController = {
    async myFailures(req, res, next) {
        return endpoint(async (req, ctx) => {
            const now = new Date();
            const year = now.getFullYear();
            const month = String(now.getMonth() + 1).padStart(2, '0');
            const start = `${year}-${month}-01`;
            const end = new Date(year, now.getMonth() + 1, 0)
                .toISOString()
                .slice(0, 10);
            const data = await prepareFailureItems(
                ctx,
                await ctx.reasons.attach(
                    await ctx.model.indexByUser(ctx.store, req.user.user_id, start, end)
                )
            );
            return { raw: true, data };
        })(req, res, next);
    },
    async index(req, res, next) {
        return endpoint(async (req, ctx) => {
            const { start, end } = FailureRequest.interval(req.query);
            const items = await ctx.reasons.attach(await ctx.model.index(ctx.store, start, end));
            const products = new Map(
                (
                    await ctx.model.products(
                        [...new Set(items.map((row) => row.product_id).filter(Boolean))],
                        ctx.store,
                        false
                    )
                ).map((row) => [row.product_id, row])
            );
            const variants = new Map(
                (
                    await ctx.model.failureVariants(
                        [...new Set(items.map((row) => row.product_variant_id).filter(Boolean))],
                        ctx.store
                    )
                ).map((row) => [row.id, row])
            );
            const finishings = new Map(
                (
                    await ctx.model.finishings(
                        [
                            ...new Set(
                                items.flatMap((row) => Laser.finishingIds(row.finishing || ''))
                            ),
                        ],
                        ctx.store,
                        false
                    )
                ).map((row) => [row.finishing_id, row])
            );
            for (const item of items) {
                const selected = Laser.finishingIds(item.finishing || '')
                        .map((id) => finishings.get(id))
                        .filter(Boolean),
                    original = products.get(item.product_id);
                let product = original
                        ? {
                              ...original,
                          }
                        : null,
                    variant = variants.get(Number(item.product_variant_id));
                if (variant && Number(variant.product_id) !== Number(item.product_id))
                    variant = null;
                if (product && variant?.failed_price != null)
                    product.failed_price = variant.failed_price;
                item.failed_price = product ? Number(product.failed_price) || 0 : 0;
                item.variant = Number(item.product_variant_id)
                    ? {
                          id: Number(item.product_variant_id),
                          label: variant
                              ? Object.values(JSON.parse(variant.options_json)).join(' / ')
                              : 'Varian tidak tersedia (#' + Number(item.product_variant_id) + ')',
                      }
                    : null;
                item.finishing_names_str = selected.length
                    ? selected.map((row) => row.name).join(', ')
                    : '-';
                const date = new Date(String(item.date).slice(0, 10) + 'T00:00:00Z');
                item.formatted_date =
                    String(date.getUTCDate()).padStart(2, '0') +
                    ' ' +
                    [
                        'Jan',
                        'Feb',
                        'Mar',
                        'Apr',
                        'May',
                        'Jun',
                        'Jul',
                        'Aug',
                        'Sep',
                        'Oct',
                        'Nov',
                        'Dec',
                    ][date.getUTCMonth()] +
                    ' ' +
                    date.getUTCFullYear();
                const size = product ? parseSize(product, item.size) : {};
                item.total_loss = product
                    ? failurePricing(
                          ctx,
                          product,
                          selected.reduce((sum, row) => sum + Number(row.failed_price), 0),
                          integer(item.quantity),
                          size.length,
                          size.width,
                          size.time,
                          size.weight,
                          item.size
                      ).amount
                    : 0;
                const labels = {
                    failure_design: 'Desain',
                    failure_print: 'Cetak',
                    failure_finishing: 'Finishing',
                    failure_cause: 'Penyebab',
                    failure_cause_other: 'Lainnya',
                };
                const details = [];
                for (const [field, label] of Object.entries(labels))
                    if (item[field] && item[field] !== '0')
                        details.push(
                            label +
                                ': ' +
                                String(item[field])
                                    .replace(/&/g, '&amp;')
                                    .replace(/</g, '&lt;')
                                    .replace(/>/g, '&gt;')
                                    .replace(/"/g, '&quot;')
                                    .replace(/'/g, '&#039;')
                        );
                item.detail_gagal = details.length ? details.join('<br>') : '-';
            }
            return {
                raw: true,
                data: items,
            };
        })(req, res, next);
    },
    async reasons(req, res, next) {
        return endpoint(async (req, ctx) => ({
            raw: true,
            data: await ctx.reasons.index(),
        }))(req, res, next);
    },
    async create(req, res, next) {
        return endpoint(async (req, ctx) => {
            const data = FailureRequest.validateCreate(req.body, ctx.store);
            const [operators] = await ctx.db.query(
                'SELECT 1 FROM users WHERE user_id=? AND store_id=? AND is_deleted=0 LIMIT 1',
                [data.user_id_fail, ctx.store]
            );
            if (!operators.length) throw new BusinessError('Operator tidak ditemukan di toko ini.');
            const product = (await ctx.model.products([data.product_id], ctx.store, true))[0];
            if (!product) throw new BusinessError('Produk tidak ditemukan di toko ini.');
            if (data.product_variant_id) {
                const variant = (
                    await ctx.model.failureVariants([data.product_variant_id], ctx.store)
                )[0];
                if (!variant || Number(variant.product_id) !== data.product_id)
                    throw new BusinessError('Varian tidak sesuai dengan produk dan toko ini.');
                if (variant.failed_price != null) product.failed_price = variant.failed_price;
            }
            const item = await prepare(ctx, product, data);
            data.size = item.size;
            data.finishing_str = item.finishing_str;
            data.failure_reason_ids = JSON.stringify(await ctx.reasons.resolve(data));
            if (!(await ctx.model.createFailure(data))) throw Error('Insert gagal');
            if (tracksStock(product)) {
                if (Number(product.stock) < item.stock)
                    throw new BusinessError('Stok produk tidak mencukupi.');
                await ctx.model.reduceStock('products', data.product_id, ctx.store, item.stock);
            }
            for (const finishing of item.finishing_stocks)
                await ctx.model.reduceStock(
                    'finishings',
                    finishing.id,
                    ctx.store,
                    finishing.quantity
                );
            return {
                message: 'Item berhasil ditambahkan.',
                modules: ['failures', 'products', 'finishings'],
            };
        }, true)(req, res, next);
    },
    async delete(req, res, next) {
        return endpoint(async (req, ctx) => {
            const value = req.body.failure_id ?? '',
                success = await ctx.model.deleteFailure(integer(value), ctx.store);
            return {
                success,
                message: success ? 'Berhasil menghapus kegagalan' : 'Gagal menghapus kegagalan',
                data: success ? value : null,
                modules: success ? ['failures'] : [],
            };
        }, true)(req, res, next);
    },
    async updateInfo(req, res, next) {
        return endpoint(async (req, ctx) => {
            await ctx.model.updateFailureInfo(FailureRequest.info(req.body, ctx.store));
            return {
                message: 'Kegagalan berhasil diperbaharui',
                modules: ['failures'],
            };
        }, true)(req, res, next);
    },
};

module.exports = FailureController;
