// Dipakai Payment dan Finance; seluruh query berjalan pada koneksi model yang diberikan.

const FinanceRefreshController = {
    async refreshFinance(model, store, date, connection) {
        const payments = await model.getPaymentsForFinance(
            date + ' 00:00:00',
            date + ' 23:59:59',
            connection
        );
        const ids = new Map();
        for (const payment of payments)
            for (const value of String(payment.order_id).split(',')) {
                const id = value.trim();
                if (id !== '') ids.set(id, parseInt(id, 10) || 0);
            }
        const lookup = new Map(
            (await model.getOrderSystemsByIds(store, [...ids.values()], connection)).map(
                (order) => [String(order.order_id), order.system]
            )
        );
        let offline = 0,
            online = 0,
            cash = 0,
            transfer = 0;
        for (const payment of payments) {
            // Pembagi tetap mencakup ID toko lain/tidak ditemukan dan bagian kosong, sesuai data lama PHP.
            const orders = String(payment.order_id).split(','),
                perOrder = Number(payment.nominal) / Math.max(orders.length, 1);
            for (const raw of orders) {
                const system = lookup.get(raw.trim());
                if (system === undefined) continue;
                if (system === 'OFFLINE') offline += perOrder;
                else online += perOrder;
                if (payment.payment_method === 'CASH') cash += perOrder;
                else transfer += perOrder;
            }
        }
        const previous = new Date(date + 'T00:00:00Z');
        previous.setUTCDate(previous.getUTCDate() - 1);
        const balance = Number(
            await model.getFinanceBalanceByDate(
                store,
                previous.toISOString().slice(0, 10),
                connection
            )
        );
        await model.saveAutomaticIncome(
            store,
            'INPUT SALDO OTOMATIS ' + date,
            balance,
            date,
            connection
        );
        const income = Number(await model.getOtherIncomeTotal(store, date, connection));
        const expenditure = Number(await model.getExpenditureTotal(store, date, connection));
        await model.saveDailyFinance(
            {
                store_id: store,
                omset_offline: offline,
                omset_online: online,
                saldo: balance + cash + income - expenditure,
                transfer,
                expenditure,
                date,
            },
            connection
        );
        return {
            success: true,
        };
    },
};

module.exports = FinanceRefreshController;
