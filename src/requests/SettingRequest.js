function themeMode(value) {
    if (value === true || value === 1) return 1;
    if (typeof value !== 'string') return 0;
    return /^[ \t\n\r\v\f]*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(value) &&
        Number(value) === 1
        ? 1
        : 0;
}

module.exports = { themeMode };
