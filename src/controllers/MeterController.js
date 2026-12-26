const MeterRequest = require('../requests/MeterRequest');
const pool = require('../config/db');
const Meter = require('../models/Meter');
const VariantModel = require('../models/ProductVariant');
const Schema = require('../models/Schema');
const Order = require('../models/Order');
const Variant = require('./ProductVariantController');
const Bundle = require('./ProductBundleController');
const Laser = require('./ProductLaserConversionController');
const Components = require('../models/ProductionComponent');
const { round, integer } = require('../utils/orderValues');
const { productUnitType } = require('../utils/productStock');
const { success } = require('../utils/response');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const asyncHandler = require('../middleware/asyncHandler');

const map = () => new Map();

const object = (value) => (value.size ? Object.fromEntries(value) : []);

const dimensions = (size) => String(size ?? '').match(/^([\d.]+)[xX]([\d.]+)$/);

const maxRows = (products) => Math.max(0, ...products.map((row) => row.rows.length));

const natural = (a, b) =>
    String(a).localeCompare(String(b), 'en', {
        numeric: true,
        sensitivity: 'base',
    });

const sorted = (totals) => [...totals].sort(([a], [b]) => natural(a, b));

const endpoint = (handler) =>
    asyncHandler(async (req, res) => {
        const connection = await pool.getConnection();
        try {
            await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await connection.query('SET TRANSACTION READ ONLY');
            await connection.beginTransaction();
            const db = {
                    query: (sql, values) =>
                        connection.query(
                            typeof sql === 'string'
                                ? {
                                      sql,
                                      dateStrings: true,
                                  }
                                : sql,
                            values
                        ),
                },
                schema = new Schema(db);
            const context = {
                db,
                store: Number(req.user.store_id),
                dates: MeterRequest.range(req),
                model: Meter,
                variants: new Variant(db, schema),
                bundles: new Bundle(db, schema),
                laser: new Laser(db, schema),
                components: new Components(db, schema),
                order: Order,
            };
            const data = await handler(context);
            await connection.commit();
            try {
                sendMgoNotificationHeaders(res, req.user.store_id);
            } catch (error) {
                console.error('Meter headers:', error.code || error.name);
            }
            return success(res, data);
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    });

const getOrderIds = endpoint((ctx) =>
    ctx.order.getOrderIdsByIntervalDate(ctx.store, ...ctx.dates, ctx.db)
);

async function areaData(ctx, category) {
    const acrylic = category === 'AKRILIK',
        products = await ctx.model.products(ctx.store, category, acrylic, ctx.db),
        byId = map(),
        groups = map(),
        totals = map();
    let total = 0;
    for (const product of products) {
        byId.set(product.product_id, product);
        groups.set(product.name, {
            name: product.name,
            rows: [],
        });
        totals.set(product.name, 0);
    }
    for (const row of await ctx.model.items(
        ctx.store,
        ...ctx.dates,
        [...byId.keys()],
        acrylic,
        ctx.db
    )) {
        const match = dimensions(row.size);
        if (!match) continue;
        const product = byId.get(row.product_id),
            p = parseFloat(match[1]) || 0,
            l = parseFloat(match[2]) || 0,
            qty = integer(row.quantity);
        let m2 = p * l * qty;
        if (acrylic) m2 = round(m2 / (productUnitType(product) === 'CM2' ? 10000 : 1), 8);
        groups.get(product.name).rows.push({
            p,
            l,
            qty,
            m2,
        });
        total = acrylic ? round(total + m2, 8) : total + m2;
        totals.set(
            product.name,
            acrylic ? round(totals.get(product.name) + m2, 8) : totals.get(product.name) + m2
        );
    }
    const data = [...groups.values()];
    return {
        product_data: data,
        max_rows: maxRows(data),
        total_all_m2: total,
        total_m2_product: object(totals),
    };
}

const getOutdoor = endpoint((ctx) => areaData(ctx, 'OUTDOOR'));
const getAkrilik = endpoint((ctx) => areaData(ctx, 'AKRILIK'));
const getIndoor = endpoint(async (ctx) => {
    const groups = map(),
        totals = map();
    let total = 0;
    for (const row of await ctx.model.joinedProducts(
        ctx.store,
        ...ctx.dates,
        'indoor',
        ctx.db
    )) {
        if (!groups.has(row.name)) {
            groups.set(row.name, {
                name: row.name,
                rows: [],
            });
            totals.set(row.name, 0);
        }
        if (!row.size || !Number(row.quantity)) continue;
        const match = dimensions(row.size);
        if (!match) continue;
        const p = parseFloat(match[1]) || 0,
            l = parseFloat(match[2]) || 0,
            qty = integer(row.quantity),
            m2 = p * l * qty;
        groups.get(row.name).rows.push({
            p,
            l,
            qty,
            m2,
        });
        total += m2;
        totals.set(row.name, totals.get(row.name) + m2);
    }
    const data = [...groups.values()];
    return {
        product_data: data,
        max_rows: maxRows(data),
        total_all_m2: total,
        total_m2_product: object(totals),
    };
});

async function legacyOnly(ctx, excludeBundle = false) {
    let filter = (await ctx.variants.isAvailable())
        ? ' AND NOT (' + VariantModel.productionSnapshotFilter() + ')'
        : '';
    if (excludeBundle && (await ctx.bundles.isAvailable()))
        filter +=
            " AND JSON_EXTRACT(IF(JSON_VALID(oi.tier_price_data),oi.tier_price_data,'{}'),'$.bundle') IS NULL";
    return filter;
}

async function quantities(ctx, category) {
    const legacy = await legacyOnly(ctx, ['TEKSTIL', 'PELENGKAP'].includes(category));
    const raw =
            category === 'PELENGKAP'
                ? await ctx.model.accessories(ctx.store, ...ctx.dates, legacy, ctx.db)
                : await ctx.model.quantities(ctx.store, ...ctx.dates, category, legacy, ctx.db),
        totals = map();
    for (const row of raw) {
        const qty = category === 'TEKSTIL' ? integer(row.total_qty) : Number(row.total_qty);
        if (qty !== 0) totals.set(row.name, (totals.get(row.name) || 0) + qty);
    }
    for (const row of await ctx.variants.productionRows(
        ctx.store,
        ...ctx.dates,
        [category],
        true,
        category === 'PELENGKAP' ? ['PCS', '~'] : null
    )) {
        totals.set(row.name, (totals.get(row.name) || 0) + Number(row.total_qty));
    }
    if (category !== 'CETAKAN')
        for (const row of await ctx.bundles.quantityRows(ctx.store, ...ctx.dates, [category]))
            totals.set(row.name, (totals.get(row.name) || 0) + row.total_qty);
    return sorted(totals)
        .map(([name, qty]) => ({
            name,
            total_qty: category === 'TEKSTIL' ? qty : round(qty, 4),
        }))
        .filter((row) => row.total_qty !== 0);
}

const getPakaian = endpoint(async (ctx) => {
    const data = await quantities(ctx, 'TEKSTIL');
    return {
        product_data: data,
        total_all_qty: data.reduce((sum, row) => sum + row.total_qty, 0),
    };
});
const getJersey = getPakaian;
const getCetakan = endpoint((ctx) => quantities(ctx, 'CETAKAN'));
const getPelengkap = endpoint((ctx) => quantities(ctx, 'PELENGKAP'));
const getComponents = endpoint(async (ctx) => {
    const rows = [
            ...(await ctx.variants.productionRows(ctx.store, ...ctx.dates)),
            ...(await ctx.bundles.quantityRows(ctx.store, ...ctx.dates)),
        ],
        totals = map();
    for (const row of rows) {
        if (!totals.has(row.name))
            totals.set(row.name, {
                component_id: null,
                ...row,
                total_qty: 0,
            });
        totals.get(row.name).total_qty += row.total_qty;
    }
    const data = [...totals.values()].filter((row) => row.total_qty !== 0);
    return {
        product_data: data,
        total_all_qty: data.reduce((sum, row) => sum + row.total_qty, 0),
    };
});
const getLaser = endpoint(async (ctx) => {
    const rules = map();
    for (const rule of await ctx.laser.getByStore(ctx.store, true)) {
        if (!rules.has(Number(rule.product_id))) rules.set(Number(rule.product_id), []);
        rules.get(Number(rule.product_id)).push(rule);
    }
    const totals = map();
    for (const row of await ctx.model.quantities(
        ctx.store,
        ...ctx.dates,
        'LASER A3',
        '',
        ctx.db
    ))
        totals.set(row.name, (totals.get(row.name) || 0) + integer(row.total_qty));
    const material = await ctx.laser.hasOrderMaterials();
    for (const row of await ctx.model.conversionItems(
        ctx.store,
        ...ctx.dates,
        [...rules.keys()],
        material,
        ctx.db
    )) {
        const rule = Laser.matchRule(
            rules.get(row.product_id),
            row.size,
            row.finishing,
            true,
            row.laser_product_id || 0
        );
        if (!rule) continue;
        const name = row.laser_material_name || rule.laser_name;
        totals.set(name, (totals.get(name) || 0) + Laser.printQuantity(row.total_qty, rule));
    }
    for (const [name, qty] of Object.entries(await ctx.bundles.laserRows(ctx.store, ...ctx.dates)))
        totals.set(name, (totals.get(name) || 0) + qty);
    for (const [name, qty] of totals) if (Number(qty) === 0) totals.delete(name);
    return {
        product_data: object(totals),
        total_all_qty: [...totals.values()].reduce((sum, qty) => sum + qty, 0),
    };
});
const getSublim = endpoint(async (ctx) => {
    const products = map();
    let total = 0;
    for (const row of await ctx.model.joinedProducts(
        ctx.store,
        ...ctx.dates,
        'sublim',
        ctx.db
    )) {
        if (!products.has(row.product_id))
            products.set(row.product_id, {
                name: row.name,
                rows: [],
            });
        if (!row.size || !Number(row.quantity)) continue;
        const match = dimensions(row.size);
        if (!match) continue;
        const p = parseFloat(match[1]) || 0,
            l = parseFloat(match[2]) || 0,
            qty = integer(row.quantity),
            m2 = p * l * qty;
        products.get(row.product_id).rows.push(
            [1.1, 1.2, 1.5, 1.8].includes(p)
                ? {
                      p: l,
                      l: p,
                      qty,
                      m2,
                  }
                : {
                      p,
                      l,
                      qty,
                      m2,
                  }
        );
        total += m2;
    }
    const data = [];
    for (const product of products.values()) {
        const widths = new Map(['1.1', '1.2', '1.5', '1.8', 'LAINNYA'].map((key) => [key, []]));
        for (const row of product.rows)
            widths.get([1.1, 1.2, 1.5, 1.8].includes(row.l) ? String(row.l) : 'LAINNYA').push(row);
        for (const [width, rows] of widths)
            if (rows.length)
                data.push({
                    name: product.name + ' (' + (width === 'LAINNYA' ? width : width + 'm') + ')',
                    rows,
                });
    }
    return {
        product_data: data,
        max_rows: maxRows(data),
        total_all_m2: total,
    };
});
const getMercendiseAkrilik = endpoint(async (ctx) =>
    (await ctx.model.quantities(ctx.store, ...ctx.dates, 'AKRILIK', '', ctx.db))
        .filter((row) => integer(row.total_qty) !== 0)
        .map((row) => ({
            name: row.name,
            total_qty: integer(row.total_qty),
        }))
);
const getDtf = endpoint(async (ctx) => {
    const groups = map();
    let dtf = 0,
        uv = 0;
    for (const row of await ctx.model.joinedProducts(
        ctx.store,
        ...ctx.dates,
        'dtf',
        ctx.db
    )) {
        const isUV = String(row.category_name).trim().toUpperCase() === 'DTF UV',
            pcs = String(row.unit_type).trim().toUpperCase() === 'PCS',
            isA3 = !isUV && pcs,
            isUV_A3 = isUV && pcs,
            key = pcs ? (isUV ? 'pcs:uv' : 'pcs:dtf') : 'product:' + row.product_id;
        if (!groups.has(key))
            groups.set(key, {
                name: pcs ? (isUV ? 'DTF UV PCS' : 'DTF PCS') : row.name,
                isA3,
                isUV,
                isUV_A3,
                rows: [],
            });
        if (!Number(row.quantity)) continue;
        const qty = integer(row.quantity);
        let total = 0,
            p = 0;
        if (pcs) {
            total = qty;
            if (isUV) uv += qty * 0.2;
            else dtf += qty * 0.2;
        } else {
            const match = dimensions(row.size);
            if (match) {
                p = parseFloat(match[1]) || 0;
                total = p * qty;
                if (isUV) uv += total;
                else dtf += total;
            }
        }
        groups.get(key).rows.push({
            p,
            qty,
            total,
        });
    }
    const data = [...groups.values()];
    return {
        product_data: data,
        max_rows: maxRows(data),
        total_panjang_dtf: round(dtf),
        total_panjang_dtf_uv: round(uv),
    };
});
const getBahanSublim = endpoint(async (ctx) => {
    const rows = await ctx.model.materials(ctx.store, ...ctx.dates, ctx.db),
        names = new Map(
            (await ctx.components.getByStore(ctx.store)).map((row) => [Number(row.id), row.name])
        ),
        meteran = map(),
        kiloan = map();
    for (const row of rows) {
        let saved = Variant.snapshot(row);
        if (!saved && row.variant_unit_type === 'KG')
            saved = {
                category: row.variant_category_name,
                product_name: row.variant_product_name,
                unit_type: 'KG',
                components: [],
                label: '',
            };
        if (!saved) continue;
        const category = String(saved.category || '')
                .trim()
                .toUpperCase(),
            productName = saved.product_name || '',
            unit = String(row.variant_unit_type ?? saved.unit_type ?? '')
                .trim()
                .toUpperCase(),
            qty = integer(row.quantity);
        if (
            category !== 'SUBLIM' ||
            (unit !== 'KG' && !String(productName).toUpperCase().includes('BAHAN')) ||
            qty <= 0
        )
            continue;
        const size = String(row.size || '')
                .trim()
                .toUpperCase(),
            weight = unit === 'KG' ? size.match(/^(\d+(?:\.\d+)?)$/) : null,
            area = size.match(/^(\d+(?:\.\d+)?)[X](\d+(?:\.\d+)?)$/);
        if (
            (!weight && !area) ||
            (weight && Number(weight[1]) <= 0) ||
            (area && (Number(area[1]) <= 0 || Number(area[2]) <= 0))
        )
            continue;
        const components = saved.components.length
            ? saved.components
            : [
                  {
                      name: productName + (saved.label ? ' - ' + saved.label : ''),
                      quantity: 1,
                  },
              ];
        for (const component of components) {
            const factor = Number(component.quantity);
            if (factor <= 0) continue;
            const name = names.get(Number(component.component_id || 0)) ?? component.name,
                target = weight ? kiloan : meteran;
            if (!target.has(name))
                target.set(name, {
                    name,
                    rows: [],
                });
            if (weight) {
                const kg = round(Number(weight[1]) * factor, 4);
                target.get(name).rows.push({
                    kg,
                    qty,
                    kg_total: round(kg * qty, 4),
                });
            } else {
                const p = round(Number(area[1]) * factor, 4),
                    l = Number(area[2]);
                target.get(name).rows.push({
                    p,
                    l,
                    qty,
                    m2: round(p * l * qty, 4),
                });
            }
        }
    }
    const meter = sorted(meteran).map(([, row]) => row),
        kg = sorted(kiloan).map(([, row]) => row);
    return {
        meteran: meter,
        kiloan: kg,
        max_rows: maxRows([...meter, ...kg]),
    };
});
const getFinishingPakaian = endpoint(async (ctx) => {
    const finishings = await ctx.model.finishings(ctx.store, ctx.db),
        totals = new Map(finishings.map((row) => [String(row.finishing_id), 0]));
    for (const row of await ctx.model.finishingItems(ctx.store, ...ctx.dates, ctx.db)) {
        const qty = integer(Number(row.quantity) > 0 ? row.quantity : 1);
        for (const id of String(row.finishing)
            .split(',')
            .map((id) => id.trim()))
            if (totals.has(id)) totals.set(id, totals.get(id) + qty);
    }
    const data = finishings
        .map((row) => ({
            name: row.name,
            total_qty: totals.get(String(row.finishing_id)),
        }))
        .filter((row) => row.total_qty !== 0);
    return {
        data,
        total_all: data.reduce((sum, row) => sum + row.total_qty, 0),
    };
});
const getFinishingJersey = getFinishingPakaian;
module.exports = {
    getOrderIds,
    getOutdoor,
    getIndoor,
    getAkrilik,
    getJersey,
    getPakaian,
    getComponents,
    getLaser,
    getSublim,
    getMercendiseAkrilik,
    getDtf,
    getCetakan,
    getPelengkap,
    getBahanSublim,
    getFinishingJersey,
    getFinishingPakaian,
};
