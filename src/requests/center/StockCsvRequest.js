const Input = require('./StockRequest');
const BusinessError = require('../../utils/BusinessError');
function parse(text, delimiter) {
    const rows = [];
    let row = [],
        cell = '',
        quoted = false,
        closed = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"') {
                if (text[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else {
                    quoted = false;
                    closed = true;
                }
            } else cell += c;
            continue;
        }
        if (c === '"' && !cell && !closed) {
            quoted = true;
            continue;
        }
        if (c === delimiter) {
            row.push(cell);
            cell = '';
            closed = false;
            continue;
        }
        if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
            closed = false;
            if (rows.length > 20001) throw new BusinessError('CSV maksimal 20.000 baris barang.');
            continue;
        }
        if (closed && !/\s/.test(c)) throw new BusinessError('Tanda kutip CSV tidak valid.');
        if (!closed) cell += c;
    }
    if (quoted) throw new BusinessError('Tanda kutip CSV belum ditutup.');
    if (row.length || cell || closed) {
        row.push(cell);
        rows.push(row);
    }
    return rows;
}
function read(file) {
    if (
        !file ||
        !Buffer.isBuffer(file.buffer) ||
        !String(file.originalname).toLowerCase().endsWith('.csv')
    )
        throw new BusinessError('Pilih file CSV yang valid.');
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer).replace(/^\uFEFF/, '');
    } catch {
        throw new BusinessError('Gunakan CSV UTF-8.');
    }
    const first = text.split(/\r?\n/, 1)[0];
    let delimiter = null,
        legacy = false;
    for (const d of [',', ';']) {
        let header;
        try {
            header = parse(first, d)[0]?.map((c) => c.trim().toLowerCase());
        } catch {
            continue;
        }
        if (
            JSON.stringify(header) ===
            JSON.stringify(['nama kategori', 'nama barang', 'varian', 'satuan', 'harga dasar'])
        ) {
            delimiter = d;
            break;
        }
        if (
            JSON.stringify(header) ===
            JSON.stringify(['nama kategori', 'nama barang', 'ukuran', 'harga dasar'])
        ) {
            delimiter = d;
            legacy = true;
            break;
        }
    }
    if (!delimiter)
        throw new BusinessError(
            'Gunakan header Nama Kategori, Nama Barang, Varian, Satuan, Harga Dasar. Format lama Ukuran juga diterima.'
        );
    const result = [];
    for (const [i, row] of parse(text, delimiter).entries()) {
        if (!i) continue;
        const values = row.map((c) => c.trim());
        if (values.every((v) => v === '')) continue;
        if (values.length !== (legacy ? 4 : 5))
            throw new BusinessError('Baris ' + (i + 1) + ': jumlah kolom tidak sesuai header.');
        result.push({
            category: Input.field(values[0]),
            name: Input.field(values[1]),
            ...Input.metadata(
                legacy ? { size: values[2] } : { variant: values[2], unit_type: values[3] }
            ),
            price: Input.decimal((values[legacy ? 3 : 4] || '0').replace(',', '.')),
        });
    }
    if (!result.length) throw new BusinessError('CSV tidak berisi data barang.');
    return result;
}
function encode(rows) {
    return (
        rows
            .map((row) =>
                row
                    .map((value) => {
                        const text = String(value ?? '');
                        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
                    })
                    .join(',')
            )
            .join('\n') + '\n'
    );
}
module.exports = { read, encode };
