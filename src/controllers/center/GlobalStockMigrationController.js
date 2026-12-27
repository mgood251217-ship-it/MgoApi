const StockContext = require('./StockContext');
const Input = StockContext.Input;
const GlobalStock = require('../../models/center/GlobalStock');
const N = require('../../utils/globalStockNumbers');
const BusinessError = require('../../utils/BusinessError');

const GlobalStockMigrationController = {
    async migrate(req, res, next) {
        return StockContext.write(async ({ model, schema, store, input, db }) => {
            const { target, sources } = Input.migration(input),
                ids = [...sources, target].sort((a, b) => a - b);
            if (!(await schema.has('global_stock_monthly_values', 'opening_adjustment')))
                throw new BusinessError('Skema penyesuaian pembukaan stok belum tersedia.');
            const stocks = await model.stocks(store, ids),
                destination = stocks.find((r) => Number(r.id) === target);
            if (stocks.length !== ids.length || !destination)
                throw new BusinessError('Barang sumber atau tujuan tidak tersedia pada toko ini.');
            const masters = [
                ...new Set(
                    stocks.map((r) => Number(r.global_stock_master_id || 0)).filter(Boolean)
                ),
            ];
            if (masters.length > 1)
                throw new BusinessError('Barang terhubung ke master stok opname berbeda.');
            if (stocks.some((r) => r.unit_type !== destination.unit_type))
                throw new BusinessError('Satuan semua barang sumber dan tujuan harus sama.');
            if (await model.foreignHistory(store, ids))
                throw new BusinessError(
                    'Ada riwayat barang yang memakai cabang berbeda dari pemiliknya.'
                );
            const deliveries = await model.migrationDeliveries(store, ids),
                snapshots = new Map(),
                months = new Set(),
                dailyTotals = new Map(),
                monthNet = new Map(),
                itemNet = new Map(),
                firstDaily = new Map();
            const key = (id, month) => id + ':' + month;
            for (const row of await model.monthly(store, ids)) {
                const month = row.month_year,
                    id = Number(row.global_stock_id),
                    k = key(id, month);
                if (!/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(month) || snapshots.has(k))
                    throw new BusinessError('Periode atau saldo bulanan ganda tidak valid.');
                snapshots.set(k, N.read(row.final_stock));
                months.add(month);
            }
            for (const row of await model.daily(store, ids)) {
                const date = String(row.date).slice(0, 10);
                Input.date(date + ' 00:00:00');
                const id = Number(row.global_stock_id),
                    month = date.slice(0, 7),
                    incoming = N.read(row.stock_in),
                    outgoing = N.read(row.stock_out),
                    change = N.sum(incoming, -outgoing),
                    k = key(id, month);
                months.add(month);
                monthNet.set(k, N.sum(monthNet.get(k) || 0n, change));
                itemNet.set(id, N.sum(itemNet.get(id) || 0n, change));
                firstDaily.set(
                    id,
                    firstDaily.has(id) && firstDaily.get(id) < month ? firstDaily.get(id) : month
                );
                const old = dailyTotals.get(date) || { in: 0n, out: 0n };
                dailyTotals.set(date, {
                    in: N.sum(old.in, incoming),
                    out: N.sum(old.out, outgoing),
                });
            }
            const today = Input.today().slice(0, 7);
            months.add(today);
            const opening = new Map(),
                firstMonth = new Map(),
                balances = new Map(),
                daily = new Map(),
                monthly = new Map();
            for (const stock of stocks) {
                const id = Number(stock.id);
                balances.set(id, 0n);
                if (![...snapshots.keys()].some((k) => k.startsWith(id + ':'))) {
                    firstMonth.set(id, firstDaily.get(id) || today);
                    const stored = N.read(stock.current_stock);
                    opening.set(id, stored !== 0n ? N.sum(stored, -(itemNet.get(id) || 0n)) : 0n);
                }
            }
            let previous = null,
                ending = 0n;
            for (const month of [...months].sort()) {
                ending = 0n;
                let net = 0n;
                for (const stock of stocks) {
                    const id = Number(stock.id),
                        k = key(id, month),
                        change = monthNet.get(k) || 0n;
                    net = N.sum(net, change);
                    let balance = balances.get(id);
                    if (firstMonth.get(id) === month) balance = N.sum(balance, opening.get(id));
                    balance = snapshots.has(k) ? snapshots.get(k) : N.sum(balance, change);
                    balances.set(id, balance);
                    ending = N.sum(ending, balance);
                }
                const initial = N.sum(ending, -net),
                    adjustment = N.sum(initial, -(previous ?? 0n));
                monthly.set(month, {
                    initial: N.decimal(initial),
                    final: N.decimal(ending),
                    adjustment: N.decimal(adjustment),
                });
                previous = ending;
            }
            for (const [date, row] of dailyTotals)
                daily.set(date, { in: N.decimal(row.in), out: N.decimal(row.out) });
            await model.replaceHistory(store, ids, target, daily, monthly);
            await model.moveDeliveries(store, sources, target);
            await GlobalStock.core.updateCurrentStock(target, store);
            const savedDaily = await model.daily(store, [target]),
                savedMonthly = await model.monthly(store, [target]);
            if (savedDaily.length !== daily.size || savedMonthly.length !== monthly.size)
                throw new BusinessError('Jumlah riwayat hasil migrasi tidak sesuai.');
            for (const row of savedDaily) {
                const expected = daily.get(String(row.date).slice(0, 10));
                if (
                    !expected ||
                    N.read(row.stock_in) !== N.read(expected.in) ||
                    N.read(row.stock_out) !== N.read(expected.out)
                )
                    throw new BusinessError(
                        'Riwayat harian gabungan tidak dapat disimpan dengan tepat.'
                    );
            }
            for (const row of savedMonthly) {
                const expected = monthly.get(row.month_year);
                if (
                    !expected ||
                    N.read(row.initial_stock) !== N.read(expected.initial) ||
                    N.read(row.final_stock) !== N.read(expected.final) ||
                    N.read(row.opening_adjustment) !== N.read(expected.adjustment)
                )
                    throw new BusinessError(
                        'Saldo bulanan gabungan tidak dapat disimpan dengan tepat.'
                    );
            }
            if (
                N.read((await model.find('global_stocks', target, store, true)).current_stock) !==
                ending
            )
                throw new BusinessError('Saldo gabungan tidak dapat disimpan dengan tepat.');
            await model.deleteSources(store, sources);
            if (masters.length) await model.link(store, target, masters[0]);
            return {
                target_id: target,
                merged: sources.length,
                current_stock: N.number(ending),
                _stores: [
                    ...new Set([
                        store,
                        ...deliveries.flatMap((d) => [Number(d.store_id), Number(d.to_store_id)]),
                    ]),
                ].filter(Boolean),
            };
        })(req, res, next);
    },
};

module.exports = GlobalStockMigrationController;
