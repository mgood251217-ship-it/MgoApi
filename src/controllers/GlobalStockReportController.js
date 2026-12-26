const N = require('../utils/globalStockNumbers');

class GlobalStockReportController {
    constructor(model, connection = null) {
        this.model = model;
        this.connection = connection;
    }

    numeric(rows, columns) {
        return rows.map((row) => ({
            ...row,
            ...Object.fromEntries(columns.map((column) => [column, N.number(N.read(row[column]))])),
        }));
    }

    async getData(store, month, categories = null) {
        const days = new Date(
            Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)
        ).getUTCDate();
        categories =
            categories ??
            (await this.model.getCategories(store, ...(this.connection ? [this.connection] : [])));
        const stocks_list = await this.model.getStocks(
                store,
                ...(this.connection ? [this.connection] : [])
            ),
            stocks = new Map();
        for (const row of stocks_list) {
            const daily = {};
            for (let day = 1; day <= days; day++)
                daily[day] = {
                    sm: 0n,
                    sk: 0n,
                    transfer_in: 0n,
                    transfer_out: 0n,
                };
            stocks.set(row.id, {
                ...row,
                sa_awal: 0n,
                sa_akhir: 0n,
                daily,
            });
        }
        const awal_list = await this.model.getMonthlyValues(
                store,
                month,
                ...(this.connection ? [this.connection] : [])
            ),
            snapshots = new Set();
        for (const row of awal_list) {
            const stock = stocks.get(row.global_stock_id);
            if (stock) {
                stock.sa_awal = N.read(row.initial_stock);
                stock.sa_akhir = N.read(row.final_stock);
                if (row.month_year === month) snapshots.add(row.global_stock_id);
            }
        }
        const daily_list = await this.model.getDailyValues(
            store,
            month + '%',
            ...(this.connection ? [this.connection] : [])
        );
        for (const row of daily_list) {
            const stock = stocks.get(row.global_stock_id),
                day = stock?.daily[row.day_date];
            if (day) {
                const incoming = N.read(row.stock_in),
                    outgoing = N.read(row.stock_out);
                day.sm = N.sum(day.sm, incoming);
                day.sk = N.sum(day.sk, outgoing);
                if (!snapshots.has(row.global_stock_id))
                    stock.sa_akhir = N.sum(stock.sa_akhir, incoming - outgoing);
            }
        }
        for (const row of await this.model.getTransferDailyTotals(
            store,
            month + '%',
            ...(this.connection ? [this.connection] : [])
        )) {
            const day = stocks.get(row.global_stock_id)?.daily[row.day_date];
            if (day) {
                day.transfer_in = N.sum(day.transfer_in, N.read(row.stock_in));
                day.transfer_out = N.sum(day.transfer_out, N.read(row.stock_out));
            }
        }
        const grouped_stocks = Object.create(null),
            stock_rows = [];
        for (const stock of stocks.values()) {
            stock.sa_awal = N.number(stock.sa_awal);
            stock.sa_akhir = N.number(stock.sa_akhir);
            for (const day of Object.values(stock.daily))
                for (const key of Object.keys(day)) day[key] = N.number(day[key]);
            stock_rows.push(stock);
            ((grouped_stocks[stock.category_name] ??= Object.create(null))[stock.name] ??=
                Object.create(null))[stock.id] = stock;
        }
        return {
            stock_rows,
            categories,
            stocks_list: this.numeric(stocks_list, ['current_stock']),
            awal_list: this.numeric(awal_list, ['initial_stock', 'final_stock']),
            daily_list: this.numeric(daily_list, ['stock_in', 'stock_out']),
            grouped_stocks: stock_rows.length ? grouped_stocks : [],
        };
    }
}

module.exports = GlobalStockReportController;
