const BusinessError = require('../utils/BusinessError');
const { passwordPolicyError } = require('../utils/password');

const upper = (value) => value.replace(/[a-z]/g, (letter) => letter.toUpperCase());

const lower = (value) => value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

function usernamePolicyError(username) {
    if (typeof username !== 'string') return 'Username tidak valid.';
    if (!username) return '';
    if (username.length < 6) return 'Username minimal 6 karakter.';
    if (!/^[a-z0-9]+$/.test(username))
        return 'Username hanya boleh huruf kecil dan angka.';
    return '';
}

function text(value = '') {
    if (typeof value !== 'string') throw new BusinessError('Data user tidak valid.');
    const trimChar = (character) => {
        const code = character.charCodeAt(0);
        return code === 0 || (code >= 9 && code <= 13) || code === 32;
    };
    let start = 0;
    let end = value.length;
    while (start < end && trimChar(value[start])) start++;
    while (end > start && trimChar(value[end - 1])) end--;
    return value.slice(start, end);
}

function validate(req) {
    const body = req.body || {},
        id = parseInt(body.user_id, 10);
    const rawUsername = text(body.username);
    const data = {
        id: Number.isSafeInteger(id) ? id : 0,
        name: upper(text(body.name)),
        username: lower(rawUsername),
        password: body.password ?? '',
        initial: upper(text(body.initial)),
        role: upper(text(body.role)),
        store_id: req.user.store_id,
        picture: body.old_picture ?? '',
    };
    if (!data.id) throw new BusinessError('ID user tidak ditemukan.');
    if (!rawUsername) throw new BusinessError('Username wajib diisi.');
    const usernameError = usernamePolicyError(rawUsername);
    if (usernameError) throw new BusinessError(usernameError);
    return data;
}

function password(data) {
    if (typeof data.password !== 'string') throw new BusinessError('Data user tidak valid.');
    const error = passwordPolicyError(data.password);
    if (error) throw new BusinessError(error);
}

module.exports = { validate, password };
