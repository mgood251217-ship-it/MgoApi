const Input = require('./ManagementRequest');
const { moneyInputDecimal } = require('../../utils/money');
const BusinessError = require('../../utils/BusinessError');
function update(body, before, expenditure) {
    const nominal = moneyInputDecimal(body.nominal ?? 0);
    if (nominal === null)
        throw new BusinessError('Nominal harus berupa angka dengan maksimal 2 angka desimal.');
    const data = {
        nominal,
        information: Input.text(body.information),
        date: Input.date(body.date).slice(0, 10),
    };
    if (expenditure)
        data.expenditure_category_id = Input.id(
            body.expenditure_category_id ?? before.expenditure_category_id,
            'Kategori pengeluaran tidak valid.',
            0
        );
    return data;
}
module.exports = { update };
