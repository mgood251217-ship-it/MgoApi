const Input = require('./ManagementRequest');
const PaymentInput = require('../PaymentRequest');
const { moneyDecimal } = require('../../utils/money');

function update(body) {
    const nominal = PaymentInput.nominal(body);
    PaymentInput.validateNominal(nominal, false);
    return {
        nominal: moneyDecimal(nominal),
        payment_method: PaymentInput.method(
            { payment_method: Input.text(body.payment_method).toUpperCase() },
            false
        ),
        date: Input.date(body.tanggal ?? body.date),
        information: Input.text(body.keterangan),
    };
}
module.exports = { update };
