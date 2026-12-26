const BusinessError = require('../utils/BusinessError');

function text(value = '') {
    if (!['string', 'number'].includes(typeof value))
        throw new BusinessError('Data mesin tidak valid.');
    const string = String(value);
    const trimChar = (character) => {
        const code = character.charCodeAt(0);
        return code === 0 || (code >= 9 && code <= 13) || code === 32;
    };
    let start = 0;
    let end = string.length;
    while (start < end && trimChar(string[start])) start++;
    while (end > start && trimChar(string[end - 1])) end--;
    return string.slice(start, end);
}

function machine(req) {
    return { name: text(req.body.name), type: text(req.body.type), store_id: req.user.store_id };
}

function updateMachine(req) {
    const data = machine(req);
    data.machine_id = text(req.body.machine_id);
    if (!data.machine_id || data.machine_id === '0')
        throw new BusinessError('ID mesin tidak ditemukan.');
    return data;
}
function deleteMachine(req) {
    const id = req.body.machine_id ?? 0;
    if (!id || id === '0') throw new BusinessError('ID mesin tidak ditemukan.');
    if (!['number', 'string'].includes(typeof id))
        throw new BusinessError('Data mesin tidak valid.');
    return id;
}
function logo(req) {
    const requested = req.query.path;
    if (!requested || requested === '0' || typeof requested !== 'string')
        return { error: 'path required', status: 400 };
    const match = /^store\/([^/\\\0:]+)$/.exec(requested);
    const filename = match?.[1];
    if (!filename || filename === '.' || filename === '..')
        return { error: 'Logo not found', status: 404 };
    return { filename };
}

module.exports = { machine, updateMachine, deleteMachine, logo };
