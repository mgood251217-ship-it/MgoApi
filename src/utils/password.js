const bcrypt = require('bcryptjs');

function passwordPolicyError(password) {
    if (typeof password !== 'string') return 'Sandi tidak valid.';
    if (!password) return '';
    if (/\s/.test(password))
        return 'Sandi tidak boleh mengandung spasi atau whitespace.';
    if (password.length < 8) return 'Sandi minimal 8 karakter.';
    if (!/[a-z]/.test(password)) return 'Sandi harus memiliki huruf kecil.';
    if (!/[A-Z]/.test(password)) return 'Sandi harus memiliki huruf besar.';
    if (!/(?:\d|[^A-Za-z0-9\s])/.test(password))
        return 'Sandi harus memiliki angka atau karakter khusus.';
    return '';
}

async function hashPassword(plain) {
    const salt = await bcrypt.genSalt(10);
    return bcrypt.hash(plain, salt);
}

async function comparePassword(plain, hash) {
    const normalized = hash.startsWith('$2y$') ? hash.replace('$2y$', '$2a$') : hash;
    return bcrypt.compare(plain, normalized);
}

module.exports = { hashPassword, comparePassword, passwordPolicyError };
