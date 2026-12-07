function moneyCents(value) {
    if (!['number', 'string'].includes(typeof value)) return null;
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return null;
        value = value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
    }
    const parts = String(value)
        .trim()
        .match(/^(-?)([0-9]{1,15})(?:\.([0-9]+))?$/);
    if (!parts) return null;
    const fraction = (parts[3] || '').padEnd(3, '0');
    const cents =
        BigInt(parts[2]) * 100n +
        BigInt(fraction.slice(0, 2)) +
        (Number(fraction[2]) >= 5 ? 1n : 0n);
    return parts[1] ? -cents : cents;
}

function moneyDecimal(value) {
    const cents = BigInt(value),
        absolute = cents < 0n ? -cents : cents;
    return `${cents < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

function paymentInputCents(value) {
    return ['number', 'string'].includes(typeof value) &&
        /^[0-9]{1,13}(?:\.[0-9]{1,2})?$/.test(String(value).trim())
        ? moneyCents(value)
        : null;
}

function moneyInputDecimal(value) {
    if (
        !['number', 'string'].includes(typeof value) ||
        !/^-?[0-9]{1,13}(?:\.[0-9]{1,2})?$/.test(String(value).trim())
    )
        return null;
    return moneyDecimal(moneyCents(value));
}

function formatMoneyNumber(value) {
    const cents = moneyCents(value) ?? 0n,
        absolute = cents < 0n ? -cents : cents;
    return (
        (cents < 0n ? '-' : '') +
        String(absolute / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') +
        (absolute % 100n ? ',' + String(absolute % 100n).padStart(2, '0') : '')
    );
}

module.exports = {
    moneyCents,
    moneyDecimal,
    paymentInputCents,
    moneyInputDecimal,
    formatMoneyNumber,
};
