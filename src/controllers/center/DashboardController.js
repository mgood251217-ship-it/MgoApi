const Dashboard = require('../../models/center/Dashboard');
const transaction = require('../../utils/centerTransaction');

const { success } = require('../../utils/response');

const DashboardController = {
    async index(req, res) {
        const data = await transaction(async (db) => {
            const summary = await Dashboard.summary(req.administrator.access);
            return {
                totalCabang: summary.totalCabang,
                totalUsers: summary.totalUsers,
                totalOrders: summary.totalOrders,
                totalTransaksiFormatted:
                    'Rp ' +
                    new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(
                        summary.totalTransaksi
                    ),
                locations: (await Dashboard.locations(req.administrator.access)).map((row) => ({
                    ...row,
                    latitude: Number(row.latitude),
                    longitude: Number(row.longitude),
                })),
            };
        }, true);
        return success(res, data);
    },
};

module.exports = DashboardController;
