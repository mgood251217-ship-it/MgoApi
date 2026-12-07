const Input = require('./ManagementRequest');
const BusinessError = require('../../utils/BusinessError');

function validate(body, creating = false) {
    const data = Object.fromEntries(
        ['name', 'address', 'nomor', 'branch', 'email'].map((key) => [key, Input.text(body[key])])
    );
    data.owner_id = body.owner_id ? Input.id(body.owner_id) : null;
    if (!data.name || !data.address || !data.branch || !data.email || (creating && !data.owner_id))
        throw new BusinessError('Field wajib diisi: nama, alamat, cabang, email, dan owner.');
    return data;
}
function copy(body) {
    if (body.confirmed !== '1') throw new BusinessError('Konfirmasi impor terlebih dahulu.');
    if (typeof body.password !== 'string' || !body.password)
        throw new BusinessError('Masukkan sandi akun Anda.');
    const source = Input.id(body.source_store_id),
        target = Input.id(body.target_store_id);
    if (source === target) throw new BusinessError('Pilih toko sumber dan tujuan yang berbeda.');
    return { source, target, password: body.password };
}
module.exports = { validate, copy };
