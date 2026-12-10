const Model = require('../../models/center/Dashboard');
const transaction = require('../../utils/centerTransaction');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');

const index = asyncHandler(async (req, res) => {
    const data = await transaction(async (db) => {
        const model = new Model(db),
            summary = await model.summary(req.administrator.access);
        return {
            totalCabang: summary.totalCabang,
            totalUsers: summary.totalUsers,
            totalOrders: summary.totalOrders,
            totalTransaksiFormatted:
                'Rp ' +
                new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(
                    summary.totalTransaksi
                ),
            locations: (await model.locations(req.administrator.access)).map((row) => ({
                ...row,
                latitude: Number(row.latitude),
                longitude: Number(row.longitude),
            })),
        };
    }, true);
    return success(res, data);
});
module.exports = { index };
