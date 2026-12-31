const Input = require('./ManagementRequest');
const BusinessError = require('../../utils/BusinessError');
const { passwordPolicyError } = require('../../utils/password');

function validate(body, creating = false) {
    const data = {
        store_id: Input.id(body.store_id, 'Toko tidak valid.'),
        name: Input.text(body.name),
        username: Input.text(body.username),
        initial: Input.text(body.initial),
        role: Input.text(body.role).toUpperCase(),
    };
    if (!data.name || !data.username || !data.role || (creating && !body.password))
        throw new BusinessError('Field wajib (Nama, Username, Peran, Toko) harus diisi.');
    if (body.password != null && typeof body.password !== 'string')
        throw new BusinessError('Sandi tidak valid.');
    const passwordError = passwordPolicyError(body.password ?? '');
    if (passwordError) throw new BusinessError(passwordError);
    return data;
}
module.exports = { validate };
