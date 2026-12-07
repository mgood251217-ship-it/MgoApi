const BusinessError = require('./BusinessError');

const SECTIONS = ['OUTDOOR', 'INDOOR', 'DTF', 'SUBLIM', 'ENGRAVE'];

function normalizeProductionSections(value) {
    if (value === null || value === undefined || value === '') return [];
    if (typeof value === 'string') value = value.split(',');
    if (!Array.isArray(value)) throw new BusinessError('Bagian produksi tidak valid.');
    const selected = value.map((section) => {
        if (typeof section !== 'string') throw new BusinessError('Bagian produksi tidak valid.');
        const name = section.trim().toUpperCase();
        if (!SECTIONS.includes(name)) throw new BusinessError('Bagian produksi tidak valid.');
        return name;
    });
    return SECTIONS.filter((section) => selected.includes(section));
}

function effectiveProductionSections(value, role) {
    return role.trim().toUpperCase() === 'PRODUKSI'
        ? [normalizeProductionSections(value)[0] || 'OUTDOOR']
        : [];
}

function requestedProductionSections(input, role, previous, available) {
    if (role.trim().toUpperCase() !== 'PRODUKSI') return '';
    const supplied =
        Object.hasOwn(input, 'production_sections') ||
        Object.hasOwn(input, 'production_sections_present');
    const sections = normalizeProductionSections(
        supplied ? (input.production_sections ?? []) : previous
    );
    if (supplied && sections.length > 1) throw new BusinessError('Pilih satu bagian produksi.');
    if (!available && sections.length)
        throw new BusinessError('Jalankan SQL pengaturan bagian produksi terlebih dahulu.');
    return available ? effectiveProductionSections(sections, role).join(',') : '';
}

function productionOrderCategories(sections) {
    return {
        OUTDOOR: ['OUTDOOR'],
        INDOOR: ['INDOOR', 'DTF UV', 'ANEKA CETAK', 'LASER A3'],
        DTF: ['DTF'],
        SUBLIM: ['TEKSTIL', 'SUBLIM'],
        ENGRAVE: ['AKRILIK'],
    }[effectiveProductionSections(sections, 'PRODUKSI')[0]];
}

module.exports = {
    normalizeProductionSections,
    effectiveProductionSections,
    requestedProductionSections,
    productionOrderCategories,
};
