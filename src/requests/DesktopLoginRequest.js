const BusinessError = require('../utils/BusinessError');

function validate(req) {
    const ticket = req.body.ticket;
    if (typeof ticket !== 'string' || !/^[a-f0-9]{64}$/.test(ticket))
        throw new BusinessError('Tautan MGO tidak valid. Klik Kelola kembali dari Center.');
    return ticket;
}

module.exports = { validate };
