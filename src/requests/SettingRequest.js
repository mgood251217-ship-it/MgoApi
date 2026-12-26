function themeMode(value) {
    if (value === true || value === 1) return 1;
    if (typeof value !== 'string') return 0;
    const text = value.trim();
    let index = 0;
    if (text[index] === '+' || text[index] === '-') index++;

    let digits = 0;
    while (text[index] >= '0' && text[index] <= '9') {
        digits++;
        index++;
    }
    if (text[index] === '.') {
        index++;
        while (text[index] >= '0' && text[index] <= '9') {
            digits++;
            index++;
        }
    }
    if (!digits) return 0;

    if (text[index] === 'e' || text[index] === 'E') {
        index++;
        if (text[index] === '+' || text[index] === '-') index++;
        const exponentStart = index;
        while (text[index] >= '0' && text[index] <= '9') index++;
        if (index === exponentStart) return 0;
    }

    return index === text.length && Number(text) === 1 ? 1 : 0;
}

module.exports = { themeMode };
