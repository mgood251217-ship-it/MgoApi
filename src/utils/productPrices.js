function productPriceValues(data) {
    const result = [];
    for (const key of ['price', 'reasonable_price', 'failed_price']) {
        const value = data[key] ?? '0';
        if (!['string', 'number'].includes(typeof value)) return null;
        const text = String(value).trim() || '0';
        if (!/^[0-9]{1,13}(?:\.[0-9]{1,2})?$/.test(text)) return null;
        result.push(text);
    }
    return result;
}

module.exports = { productPriceValues };
