const definitions = {
    'Pengguna': {
        'set_user_session': 'Kelola user',
        'migrate_user': 'Migrasi order antaruser',
    },
    'Toko': {
        'add_store': 'Tambah toko',
        'copy_store_catalog': 'Impor produk dari toko lain',
        'edit_store': 'Edit toko',
        'set_session': 'Kelola toko',
    },
    'Produk': {
        'add_product': 'Tambah produk',
        'edit_product': 'Ubah produk',
        'delete_product': 'Hapus produk',
        'migrate_product': 'Migrasi item order',
        'copy_products': 'Salin produk ke cabang lain',
        'refresh_product_cache': 'Update cache toko',
    },
    'Kategori dan finishing': {
        'add_category': 'Tambah kategori',
        'delete_category': 'Hapus kategori kosong',
        'add_finishing': 'Tambah finishing',
        'edit_finishing': 'Ubah finishing',
        'delete_finishing': 'Hapus finishing',
        'migrate_finishing': 'Migrasi finishing',
        'copy_finishings': 'Salin finishing ke cabang lain',
    },
    'Stok Opname': {
        'migrate_global_stock': 'Migrasi/gabung barang stok',
        'import_global_stock': 'Impor CSV barang stok',
        'export_global_stock': 'Ekspor CSV barang stok',
        'add_global_stock': 'Tambah barang stok',
        'edit_global_stock': 'Ubah barang stok',
        'delete_global_stock': 'Hapus barang stok',
        'add_global_stock_category': 'Tambah kategori stok',
        'edit_global_stock_category': 'Ubah kategori stok',
        'delete_global_stock_category': 'Hapus kategori stok',
    },
    'Harga dan varian': {
        'save_product_variant': 'Kelola varian dan jenis pilihan',
        'save_production_component': 'Kelola nama meteran',
        'save_package_price': 'Kelola harga paket',
        'save_laser_conversion': 'Kelola konversi print laser',
        'save_price_tiers': 'Kelola harga bertingkat',
        'save_promotion': 'Kelola promo beli gratis',
    },
};

const aliases = {
    save_product_bundle: 'save_package_price',
    delete_product_bundle: 'save_package_price',
    bulk_update_product_category: 'edit_product',
    save_product_finishings: 'edit_product',
    bulk_delete_products: 'delete_product',
};
const keys = Object.values(definitions).flatMap(Object.keys);
function permission(action) {
    const key = aliases[action] || action;
    return keys.includes(key) ? key : null;
}
function requiredFor(action, input = {}) {
    const key = permission(action),
        required = key ? [key] : [];
    if (action === 'migrate_global_stock')
        required.push('edit_global_stock', 'delete_global_stock');
    if (action === 'import_global_stock')
        required.push('add_global_stock', 'add_global_stock_category', 'edit_global_stock');
    if (action === 'delete_global_stock_category') required.push('delete_global_stock');
    if (
        action === 'migrate_product' &&
        input.delete_source_products &&
        input.delete_source_products !== '0'
    )
        required.push('delete_product');
    if (action === 'copy_products') required.push('add_product', 'add_category');
    if (action === 'copy_finishings') required.push('add_finishing', 'add_category');
    if (action === 'copy_store_catalog')
        required.push(
            'add_product',
            'add_category',
            'add_finishing',
            'save_product_variant',
            'save_production_component',
            'save_package_price',
            'save_price_tiers',
            'save_laser_conversion'
        );
    return [...new Set(required)];
}
module.exports = { definitions, keys, permission, requiredFor };
