const Tier = require('./ProductPriceTierController');
const Report = require('../models/Report');
const { productUnitType, finishingUsesLegacyLength } = require('../utils/productStock');

class MaklunReportController {
    constructor(db) {
        this.db = db;
    }

    async getData(store, start, end) {
        const maklunIn = await Report.getMaklunIn(this.db, store, start, end),
            maklunOut = await Report.getMaklunOut(this.db, store, start, end);
        const ids = [
            ...new Set(
                [...maklunIn, ...maklunOut].flatMap((row) =>
                    String(row.finishing || '')
                        .split(',')
                        .map((id) => id.trim())
                        .filter((id) => /^\d+$/.test(id))
                )
            ),
        ];
        const names = new Map(
            (await Report.getMaklunFinishingNames(this.db, ids)).map((row) => [
                String(row.finishing_id),
                row.name,
            ])
        );
        const prices = new Map(
            (await Report.getMaklunFinishingPrices(this.db, ids)).map((row) => [
                String(row.finishing_id),
                row,
            ])
        );
        const orderIds = [
            ...new Set([...maklunIn, ...maklunOut].map((row) => Number(row.order_id))),
        ];
        const fileCounts = await Report.getMaklunFileCounts(this.db, orderIds);
        const counts = new Map((fileCounts || []).map((row) => [Number(row.order_id), row]));
        for (const [list, outgoing] of [
            [maklunIn, false],
            [maklunOut, true],
        ]) {
            for (const row of list) {
                const count = counts.get(Number(row.order_id));
                row.maklun_file_count = fileCounts ? Number(count?.file_count || 0) : null;
                row.maklun_pending_file_count =
                    outgoing && fileCounts ? Number(count?.pending_count || 0) : 0;
                row.maklun_can_upload = outgoing;
            }
        }
        this.process(maklunIn, names, prices);
        this.process(maklunOut, names, prices);
        return {
            maklunIn,
            maklunOut,
        };
    }

    finishingPrice(finishing, size) {
        const price = Number(finishing.reasonable_price),
            unit = productUnitType(finishing);
        if (['PCS', '~'].includes(unit)) return price;
        if (
            finishingUsesLegacyLength(
                {
                    ...finishing,
                    unit_type: String(finishing.unit_type || '')
                        .trim()
                        .toUpperCase(),
                },
                size
            )
        )
            return price * parseFloat(size);
        const match = String(size).match(/^([\d.]+)[xX]([\d.]+)$/);
        return ['M2', 'CM2'].includes(unit) && match
            ? price * parseFloat(match[1]) * parseFloat(match[2])
            : 0;
    }

    process(rows, names, prices) {
        const extra = {
            XL: 10000,
            '2XL': 20000,
            '3XL': 30000,
            '4XL': 40000,
            '5XL': 50000,
        };
        for (const row of rows) {
            row.variant = null;
            if (Number(row.product_variant_id)) {
                let options;
                try {
                    options = JSON.parse(row.variant_options_json || '');
                } catch {}
                const values = options && typeof options === 'object' ? Object.values(options) : [];
                const label =
                    values.length &&
                    values.every((value) => ['string', 'number', 'boolean'].includes(typeof value))
                        ? values
                              .map((value) =>
                                  typeof value === 'boolean' ? (value ? '1' : '') : value
                              )
                              .join(' / ')
                        : 'Varian tidak tersedia (#' + Number(row.product_variant_id) + ')';
                row.variant = {
                    id: Number(row.product_variant_id),
                    label,
                };
            }
            delete row.variant_options_json;
            const standalone = row.product_id === null,
                labels = [];
            let finishing = 0,
                price = 0;
            for (const id of String(row.finishing || '')
                .split(',')
                .map((id) => id.trim())) {
                if (names.has(id)) labels.push(names.get(id));
                if (prices.has(id))
                    finishing += standalone
                        ? this.finishingPrice(prices.get(id), row.size || '')
                        : Number(prices.get(id).reasonable_price);
            }
            row.finishing_names = labels.length ? labels.join(', ') : '-';
            if (standalone) price = finishing;
            else if (Number(row.product_id)) {
                const unit = productUnitType(row),
                    category = row.category || '',
                    name = row.product_name || '',
                    size = row.size || '',
                    base = Number(row.reasonable_price || 0) + finishing;
                if (unit === 'MENIT') price = base * Tier.timeFromSize(size);
                else if (unit === 'KG') price = base * Tier.weightFromSize(size);
                else if (['M2', 'CM2'].includes(unit)) {
                    const m = size.match(/^([\d.]+)[xX]([\d.]+)$/);
                    if (m)
                        price =
                            parseFloat(m[1]) *
                            (unit === 'M2' && ['DTF', 'DTF UV'].includes(category)
                                ? 1
                                : parseFloat(m[2])) *
                            base;
                } else if (unit === 'PCS') {
                    price = base;
                    if (['TEKSTIL', 'PAKAIAN', 'JERSEY'].includes(category))
                        price += Object.hasOwn(extra, size) ? extra[size] : 0;
                    else if (category === 'SUBLIM' && name.includes('BAHAN')) {
                        const first = size.split(' ')[0];
                        if (first.trim() !== '' && Number.isFinite(Number(first)))
                            price *= Number(first);
                    }
                } else if (name === 'POTONG AKRILIK') {
                    price = base;
                    const first = size.split(' ')[0];
                    if (first.trim() !== '' && Number.isFinite(Number(first)))
                        price *= Number(first);
                }
            }
            row.harga_satuan_calc = price;
            row.jumlah_harga_calc = price * Number(row.quantity || 0);
        }
    }
}

module.exports = MaklunReportController;
