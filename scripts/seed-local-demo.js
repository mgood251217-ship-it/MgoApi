require('dotenv').config({ quiet: true });

const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const env = require('../src/config/env');

const demoPassword = 'Demo123!';
const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
const stockHash = (value) => require('node:crypto').createHash('sha256').update(value).digest('hex');

async function main() {
    if (!localHosts.has(String(env.db.host).toLowerCase()) || env.db.name !== 'mgo_app') {
        throw new Error('Seed demo hanya boleh dijalankan pada database lokal mgo_app.');
    }

    const connection = await mysql.createConnection({
        host: env.db.host,
        port: env.db.port,
        user: env.db.user,
        password: env.db.password,
        database: env.db.name,
    });
    const password = await bcrypt.hash(demoPassword, 10);

    try {
        await connection.query(`
            CREATE TABLE IF NOT EXISTS products (
                product_id INT NOT NULL AUTO_INCREMENT,
                category_id INT DEFAULT NULL,
                name VARCHAR(50) NOT NULL,
                price DECIMAL(15,2) NOT NULL DEFAULT 0.00,
                unit_type ENUM('PCS','M','CM','KG','MENIT','RIM','M2','CM2','~') NOT NULL DEFAULT 'PCS',
                store_id INT NOT NULL,
                stock DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
                finishing_ids LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT ('[]') CHECK (JSON_VALID(finishing_ids)),
                track_stock TINYINT(1) NOT NULL DEFAULT 1,
                global_product_id INT DEFAULT NULL,
                PRIMARY KEY (product_id),
                KEY idx_products_store_category (store_id, category_id),
                KEY idx_products_global (global_product_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await connection.beginTransaction();
        await connection.query(
            `INSERT INTO stores
                (store_id,name,branch,address,nomor,email,logo,logo_print,owner_id,administrator)
             VALUES
                (1,'MGo Demo','DEMO','Alamat contoh untuk pengujian','081234567890','demo@example.test','','',1,'center.demo'),
                (2,'MGo Cabang Bandung','BANDUNG','Jl. Contoh No. 20, Bandung','081234567891','bandung@example.test','','',5,'center.demo'),
                (3,'MGo Cabang Cimahi','CIMAHI','Jl. Contoh No. 30, Cimahi','081234567892','cimahi@example.test','','',6,'center.demo')
             ON DUPLICATE KEY UPDATE name=VALUES(name),branch=VALUES(branch),address=VALUES(address),
                nomor=VALUES(nomor),email=VALUES(email),owner_id=VALUES(owner_id),administrator=VALUES(administrator)`
        );
        await connection.query(
            `INSERT INTO users
                (user_id,name,username,password,role,production_sections,initial,picture,store_id,is_deleted)
             VALUES
                (1,'Admin Demo','demo',?,'ADMIN','','DM','',1,0),
                (2,'Produksi Demo','produksi',?,'PRODUKSI','DTF','PR','',1,0),
                (3,'Setting Demo','setting',?,'SETTING','','ST','',1,0),
                (4,'Online Demo','online',?,'ONLINE','','ON','',1,0),
                (5,'Admin Cabang Bandung','bandung',?,'ADMIN','','BD','',2,0),
                (6,'Admin Cabang Cimahi','cimahi',?,'ADMIN','','CM','',3,0)
             ON DUPLICATE KEY UPDATE name=VALUES(name),password=VALUES(password),role=VALUES(role),
                production_sections=VALUES(production_sections),initial=VALUES(initial),store_id=VALUES(store_id),is_deleted=0`,
            [password, password, password, password, password, password]
        );
        await connection.query(
            `INSERT INTO administrator (administrator_id,name,username,password,access)
             VALUES (1,'Administrator Demo','center.demo',?,'ALL')
             ON DUPLICATE KEY UPDATE name=VALUES(name),password=VALUES(password),access=VALUES(access)`,
            [password]
        );
        await connection.query(
            `INSERT INTO notification_types (code,title,message_template)
             VALUES
                ('MAKLUN_IN','Maklun Masuk','Cabang {source_store} mengirim {product} (jumlah {quantity}) untuk nota {nomorator}.'),
                ('MAKLUN_PROCESS','Proses Maklun Diperbarui','Cabang {source_store} memperbarui proses maklun {product} untuk nota {nomorator}: {process}'),
                ('ORDER_DELETE','Order Dihapus','Center ({administrator}) menghapus nota {nomorator}.'),
                ('PAYMENT_UPDATE','Pembayaran Diubah','Center ({administrator}) mengubah pembayaran nota {nomorator}. {details}'),
                ('PAYMENT_DELETE','Pembayaran Dihapus','Center ({administrator}) menghapus pembayaran {nominal} pada nota {nomorator}.'),
                ('USER_CREATE','User Ditambahkan','Center ({administrator}) menambahkan user {user}.'),
                ('USER_MOVE','User Dipindahkan','Center ({administrator}) memindahkan user {user} dari {from_store} ke {to_store}.'),
                ('STORE_UPDATE','Toko Diperbarui','Center ({administrator}) memperbarui data toko: {fields}.'),
                ('PRODUCT_CREATE','Produk Ditambahkan','Center ({administrator}) menambahkan produk {product}.'),
                ('STOCK_TRANSFER_IN','Stok Opname masuk','Cabang {source_store} mengirim {category} / {product}{variant} (jumlah {quantity} {unit}).'),
                ('MAKLUN_FILE','File Maklun','Cabang {source_store} mengirim file {file_name} untuk nota {nomorator}.')
             ON DUPLICATE KEY UPDATE title=VALUES(title),message_template=VALUES(message_template)`
        );
        await connection.query(
            `INSERT INTO activity_types (code,title)
             VALUES
                ('PAYMENT_UPDATE','Ubah Pembayaran'),
                ('PAYMENT_DELETE','Hapus Pembayaran'),
                ('ORDER_DELETE','Hapus Order'),
                ('EXPENDITURE_UPDATE','Ubah Pengeluaran'),
                ('EXPENDITURE_DELETE','Hapus Pengeluaran'),
                ('INCOME_UPDATE','Ubah Pemasukan'),
                ('INCOME_DELETE','Hapus Pemasukan'),
                ('LEGACY','Aktivitas Lama')
             ON DUPLICATE KEY UPDATE title=VALUES(title)`
        );
        await connection.query(
            `INSERT INTO user_setting (id_user_setting,user_id,mode,preview_print,customer_limit)
             VALUES (1,1,0,1,25),(2,2,0,1,25),(3,3,0,1,25),(4,4,0,1,25),
                (5,5,0,1,25),(6,6,0,1,25)
             ON DUPLICATE KEY UPDATE mode=VALUES(mode),preview_print=VALUES(preview_print),customer_limit=VALUES(customer_limit)`
        );
        await connection.query(
            `INSERT INTO categories (category_id,name,store_id)
             VALUES
                (1,'INDOOR',1),(2,'OUTDOOR',1),(3,'LASER A3',1),(4,'ANEKA CETAK',1),
                (5,'PELENGKAP',1),(6,'TEKSTIL',1),(7,'DTF',1),(8,'JASA',1),
                (9,'BAHAN BAKU',2),(10,'PRODUK CETAK',2),
                (11,'BAHAN BAKU',3),(12,'PRODUK CETAK',3)
             ON DUPLICATE KEY UPDATE name=VALUES(name),store_id=VALUES(store_id)`
        );
        await connection.query(
            `INSERT INTO finishings
                (finishing_id,category_id,name,unit_type,price,store_id,stock,track_stock,global_finishing_id)
             VALUES
                (1,1,'Laminasi Glossy','M2',7000,1,25,1,1),
                (2,1,'Laminasi Doff','M2',8000,1,18,1,NULL),
                (3,1,'Cutting Sticker','M',2500,1,100,1,NULL),
                (4,6,'Polyflex','PCS',15000,1,30,1,NULL),
                (5,3,'Finishing A3','PCS',3000,1,40,1,NULL),
                (6,5,'Sablon Satu Warna','PCS',8000,1,20,1,NULL)
             ON DUPLICATE KEY UPDATE category_id=VALUES(category_id),name=VALUES(name),
                unit_type=VALUES(unit_type),price=VALUES(price),store_id=VALUES(store_id),
                stock=VALUES(stock),track_stock=VALUES(track_stock),global_finishing_id=VALUES(global_finishing_id)`
        );
        await connection.query(
            `INSERT INTO global_products (id,name,category,unit_type,maklun_price,failed_price,track_stock)
             VALUES (1,'Kaos Cotton Combed','TEKSTIL','PCS',50000,25000,1)
             ON DUPLICATE KEY UPDATE name=VALUES(name),category=VALUES(category),
                unit_type=VALUES(unit_type),maklun_price=VALUES(maklun_price),
                failed_price=VALUES(failed_price),track_stock=VALUES(track_stock)`
        );
        await connection.query(
            `INSERT INTO global_finishings (id,name,category,unit_type,track_stock,maklun_price,failed_price)
             VALUES (1,'Laminasi Glossy','INDOOR','M2',1,5000,2500)
             ON DUPLICATE KEY UPDATE name=VALUES(name),category=VALUES(category),
                unit_type=VALUES(unit_type),track_stock=VALUES(track_stock),
                maklun_price=VALUES(maklun_price),failed_price=VALUES(failed_price)`
        );
        await connection.query(
            `INSERT INTO products
                (product_id,category_id,name,price,unit_type,store_id,stock,finishing_ids,track_stock,global_product_id)
             VALUES
                (1,2,'Banner Flexi 280gr',45000,'M',1,80,'[1,2]',1,NULL),
                (2,1,'Sticker Vinyl',65000,'M',1,45,'[1,3]',1,NULL),
                (3,6,'Kaos Cotton Combed',85000,'PCS',1,18,'[4,6]',1,1),
                (4,3,'Cetak A3+',15000,'PCS',1,100,'[5]',1,NULL),
                (5,4,'Gantungan Akrilik 5cm',12000,'PCS',1,50,'[5]',1,NULL),
                (6,3,'Akrilik 2mm',5000,'PCS',1,20,'[]',1,NULL),
                (7,5,'Paket Merchandise',120000,'PCS',1,0,'[]',0,NULL),
                (8,5,'Totebag Kanvas',50000,'PCS',1,30,'[6]',1,NULL),
                (9,8,'Jasa Desain',25000,'PCS',1,0,'[]',0,NULL),
                (10,9,'Flexi China 280gr',42000,'M',2,65,'[]',1,NULL),
                (11,9,'Tinta Eco Solvent 1L',185000,'PCS',2,12,'[]',1,NULL),
                (12,10,'Sticker Vinyl Cabang',62000,'M',2,25,'[]',1,NULL),
                (13,11,'Kaos Cotton Combed 24s',48000,'PCS',3,40,'[]',1,1),
                (14,11,'Flexi China 280gr',43000,'M',3,35,'[]',1,NULL),
                (15,12,'Totebag Kanvas Cabang',47000,'PCS',3,22,'[]',1,NULL)
             ON DUPLICATE KEY UPDATE category_id=VALUES(category_id),name=VALUES(name),
                price=VALUES(price),unit_type=VALUES(unit_type),store_id=VALUES(store_id),
                stock=VALUES(stock),finishing_ids=VALUES(finishing_ids),track_stock=VALUES(track_stock),
                global_product_id=VALUES(global_product_id)`
        );
        await connection.query(
            `INSERT INTO machine (machine_id,name,type,store_id)
             VALUES (1,'Printer Digital Demo','Digital Printing',1),(2,'Mesin Press Demo','Heat Press',1)
             ON DUPLICATE KEY UPDATE name=VALUES(name),type=VALUES(type),store_id=VALUES(store_id)`
        );
        await connection.query(
            `INSERT INTO production_components (id,store_id,name)
             VALUES
                (1,1,'Flexi China 280gr'),(2,1,'Kaos Cotton Combed 24s'),
                (3,1,'Akrilik 2mm'),(4,1,'Totebag Kanvas')
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),name=VALUES(name)`
        );
        await connection.query(
            `INSERT INTO global_stock_master_categories (id,name,name_key,source_store_id)
             VALUES (1,'Bahan Produksi',?,1)
             ON DUPLICATE KEY UPDATE name=VALUES(name),source_store_id=VALUES(source_store_id)`,
            [stockHash('BAHAN PRODUKSI')]
        );
        const stockMasters = [
            [1, 'Flexi China 280gr', 'M', 42000],
            [2, 'Tinta Eco Solvent 1L', 'PCS', 185000],
            [3, 'Kaos Cotton Combed 24s', 'PCS', 48000],
        ];
        for (const [id, name, unit, price] of stockMasters) {
            const identity = stockHash(JSON.stringify([1, name.toUpperCase(), '', unit]));
            await connection.query(
                `INSERT INTO global_stock_masters (id,category_id,name,variant,unit_type,price,identity_key,source_store_id)
                 VALUES (?,1,?,'',?,?,?,1)
                 ON DUPLICATE KEY UPDATE category_id=VALUES(category_id),name=VALUES(name),variant=VALUES(variant),
                    unit_type=VALUES(unit_type),price=VALUES(price),identity_key=VALUES(identity_key),source_store_id=VALUES(source_store_id)`,
                [id, name, unit, price, identity]
            );
        }
        await connection.query(
            `INSERT INTO global_stock_categories (id,name,store_id)
             VALUES (1,'Bahan Produksi',1),(2,'Bahan Produksi',2),(3,'Bahan Produksi',3)
             ON DUPLICATE KEY UPDATE name=VALUES(name),store_id=VALUES(store_id)`
        );
        await connection.query(
            `INSERT INTO global_stocks (id,name,variant,unit_type,current_stock,price,global_stock_category_id,store_id,global_stock_master_id)
             VALUES
                (1,'Flexi China 280gr','', 'M',49,42000,1,1,1),
                (2,'Flexi China 280gr','', 'M',21,42000,2,2,1),
                (3,'Flexi China 280gr','', 'M',32,43000,3,3,1),
                (4,'Tinta Eco Solvent 1L','', 'PCS',9,185000,1,1,2),
                (5,'Tinta Eco Solvent 1L','', 'PCS',7,185000,2,2,2),
                (6,'Kaos Cotton Combed 24s','', 'PCS',38,48000,3,3,3)
             ON DUPLICATE KEY UPDATE name=VALUES(name),variant=VALUES(variant),unit_type=VALUES(unit_type),
                current_stock=VALUES(current_stock),price=VALUES(price),global_stock_category_id=VALUES(global_stock_category_id),
                global_stock_master_id=VALUES(global_stock_master_id)`
        );
        const stockMonth = new Date();
        const monthYear = `${stockMonth.getFullYear()}-${String(stockMonth.getMonth() + 1).padStart(2, '0')}`;
        const day = (n) => `${monthYear}-${String(n).padStart(2, '0')}`;
        const monthly = [
            [1, 1, 45, 5, 49], [2, 2, 20, -2, 21], [3, 3, 30, 0, 32],
            [4, 1, 10, 0, 9], [5, 2, 8, 0, 7], [6, 3, 40, -2, 38],
        ];
        for (const [stockId, storeId, initial, adjustment, final] of monthly)
            await connection.query(
                `INSERT INTO global_stock_monthly_values (global_stock_id,store_id,initial_stock,opening_adjustment,final_stock,month_year)
                 VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE initial_stock=VALUES(initial_stock),
                    opening_adjustment=VALUES(opening_adjustment),final_stock=VALUES(final_stock)`,
                [stockId, storeId, initial, adjustment, final, monthYear]
            );
        await connection.query(
            `INSERT INTO global_stock_daily_values (id,global_stock_id,store_id,stock_in,stock_out,date)
             VALUES (1,1,1,3,0,?),(2,2,2,0,1,?),(3,3,3,2,0,?),(4,4,1,0,1,?),(5,5,2,0,1,?),(6,6,3,0,0,?)
             ON DUPLICATE KEY UPDATE global_stock_id=VALUES(global_stock_id),store_id=VALUES(store_id),
                stock_in=VALUES(stock_in),stock_out=VALUES(stock_out),date=VALUES(date)`,
            [day(5), day(8), day(10), day(12), day(13), day(14)]
        );
        await connection.query(
            `INSERT INTO global_stock_deliveries (id,store_id,to_store_id,global_stock_id,to_global_stock_id,qty,date)
             VALUES (1,1,2,1,2,4,?)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),to_store_id=VALUES(to_store_id),
                global_stock_id=VALUES(global_stock_id),to_global_stock_id=VALUES(to_global_stock_id),qty=VALUES(qty),date=VALUES(date)`,
            [day(8)]
        );
        await connection.query(
            `INSERT INTO global_product_variants
                (id,global_product_id,options_json,combination_key,maklun_price,failed_price)
             VALUES
                (1,1,'{"UKURAN":"M","WARNA":"HITAM"}',SHA2(LOWER('["M","HITAM"]'),256),50000,25000),
                (2,1,'{"UKURAN":"L","WARNA":"HITAM"}',SHA2(LOWER('["L","HITAM"]'),256),55000,27500),
                (3,1,'{"UKURAN":"XL","WARNA":"HITAM"}',SHA2(LOWER('["XL","HITAM"]'),256),60000,30000)
             ON DUPLICATE KEY UPDATE global_product_id=VALUES(global_product_id),
                options_json=VALUES(options_json),combination_key=VALUES(combination_key),
                maklun_price=VALUES(maklun_price),failed_price=VALUES(failed_price)`
        );
        await connection.query(
            `INSERT INTO product_variants
                (id,store_id,product_id,options_json,combination_key,price,global_variant_id)
             VALUES
                (1,1,3,'{"UKURAN":"M","WARNA":"HITAM"}',SHA2(LOWER('["M","HITAM"]'),256),85000,1),
                (2,1,3,'{"UKURAN":"L","WARNA":"HITAM"}',SHA2(LOWER('["L","HITAM"]'),256),95000,2),
                (3,1,3,'{"UKURAN":"XL","WARNA":"HITAM"}',SHA2(LOWER('["XL","HITAM"]'),256),105000,3)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),product_id=VALUES(product_id),
                options_json=VALUES(options_json),combination_key=VALUES(combination_key),
                price=VALUES(price),global_variant_id=VALUES(global_variant_id)`
        );
        await connection.query(
            `INSERT INTO product_variant_components (id,variant_id,name,quantity,component_id)
             VALUES
                (1,1,'Kaos Cotton Combed 24s',1,2),
                (2,2,'Kaos Cotton Combed 24s',1,2),
                (3,3,'Kaos Cotton Combed 24s',1,2)
             ON DUPLICATE KEY UPDATE variant_id=VALUES(variant_id),name=VALUES(name),
                quantity=VALUES(quantity),component_id=VALUES(component_id)`
        );
        await connection.query(
            `INSERT INTO product_price_tiers (id,store_id,product_id,quantity_above,price)
             VALUES (1,1,2,10,55000),(2,1,8,12,45000)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),product_id=VALUES(product_id),
                quantity_above=VALUES(quantity_above),price=VALUES(price)`
        );
        await connection.query(
            `INSERT INTO product_variant_price_tiers
                (id,store_id,product_id,product_variant_id,quantity_above,price)
             VALUES (1,1,3,1,10,79000),(2,1,3,2,10,89000),(3,1,3,3,10,99000)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),product_id=VALUES(product_id),
                product_variant_id=VALUES(product_variant_id),quantity_above=VALUES(quantity_above),
                price=VALUES(price)`
        );
        await connection.query(
            `INSERT INTO product_promotions (id,store_id,product_id,buy_quantity,free_quantity)
             VALUES (1,1,8,5,1)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),product_id=VALUES(product_id),
                buy_quantity=VALUES(buy_quantity),free_quantity=VALUES(free_quantity)`
        );
        await connection.query(
            `INSERT INTO product_package
                (id,store_id,product_id,finishing_id,panjang,lebar,price)
             VALUES (1,1,1,1,0.6,1.6,55000),(2,1,4,5,0,0,18000)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),product_id=VALUES(product_id),
                finishing_id=VALUES(finishing_id),panjang=VALUES(panjang),lebar=VALUES(lebar),
                price=VALUES(price)`
        );
        await connection.query(
            `INSERT INTO product_laser_conversion
                (id,store_id,product_id,laser_product_id,product_quantity,print_quantity,size,finishing_ids,price)
             VALUES (1,1,5,6,1,2,'5x5','5',2500)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),product_id=VALUES(product_id),
                laser_product_id=VALUES(laser_product_id),product_quantity=VALUES(product_quantity),
                print_quantity=VALUES(print_quantity),size=VALUES(size),
                finishing_ids=VALUES(finishing_ids),price=VALUES(price)`
        );
        await connection.query(
            `INSERT INTO product_bundles (id,store_id,product_id,price)
             VALUES (1,1,7,120000)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),product_id=VALUES(product_id),price=VALUES(price)`
        );
        await connection.query(
            `INSERT INTO product_bundle_items
                (id,bundle_id,product_id,product_variant_id,laser_conversion_id,quantity,size)
             VALUES (1,1,3,1,NULL,1,'M'),(2,1,8,NULL,NULL,1,'')
             ON DUPLICATE KEY UPDATE bundle_id=VALUES(bundle_id),product_id=VALUES(product_id),
                product_variant_id=VALUES(product_variant_id),laser_conversion_id=VALUES(laser_conversion_id),
                quantity=VALUES(quantity),size=VALUES(size)`
        );
        await connection.query(
            `INSERT INTO failure_reasons (failure_reason_id,type,name)
             VALUES
                (1,'design','Ukuran desain tidak sesuai'),
                (2,'print','Warna hasil cetak berbeda'),
                (3,'finishing','Laminasi mengelupas'),
                (4,'cause','Kesalahan operator')
             ON DUPLICATE KEY UPDATE type=VALUES(type),name=VALUES(name)`
        );
        await connection.query(
            `INSERT INTO nomorator_sessions (id,store_id,\`system\`,session,last_nomorator)
             VALUES (1,1,'OFFLINE',1,100001),(2,1,'ONLINE',1,200001)
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),\`system\`=VALUES(\`system\`),
                session=VALUES(session),last_nomorator=VALUES(last_nomorator)`
        );
        await connection.query(
            `INSERT INTO orders
                (order_id,store_id,nomorator,nomor,customer_name,total,deadline,user_id,\`system\`,date)
             VALUES (1,1,'100001','DEMO-001','Pelanggan Demo',175000,
                DATE_ADD(NOW(),INTERVAL 3 DAY),1,'OFFLINE',NOW())
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),nomorator=VALUES(nomorator),
                nomor=VALUES(nomor),customer_name=VALUES(customer_name),total=VALUES(total),
                deadline=VALUES(deadline),user_id=VALUES(user_id),\`system\`=VALUES(\`system\`),date=VALUES(date)`
        );
        await connection.query(
            `INSERT INTO order_items
                (order_item_id,store_id,order_id,product_id,judul,finishing,size,quantity,unit,amount,maklun,maklun_process,product_variant_id,product_variant_data)
             VALUES
                (1,1,1,1,'Banner Flexi 280gr','1,2','1x2',2,45000,90000,0,'BELUM',NULL,NULL),
                (2,1,1,3,'Kaos Cotton Combed','4','M',1,85000,85000,2,'BELUM',1,
                    '{"id":1,"options":{"UKURAN":"M","WARNA":"HITAM"},"components":[{"name":"Kaos Cotton Combed 24s","quantity":1,"component_id":2}],"category":"TEKSTIL","unit_type":"PCS"}')
             ON DUPLICATE KEY UPDATE store_id=VALUES(store_id),order_id=VALUES(order_id),
                product_id=VALUES(product_id),judul=VALUES(judul),finishing=VALUES(finishing),
                size=VALUES(size),quantity=VALUES(quantity),unit=VALUES(unit),amount=VALUES(amount),
                maklun=VALUES(maklun),maklun_process=VALUES(maklun_process),
                product_variant_id=VALUES(product_variant_id),product_variant_data=VALUES(product_variant_data)`
        );
        await connection.query(
            `INSERT INTO projects (project_id,order_id,status,process,user_id,date)
             VALUES (1,1,'BELUM BAYAR','BELUM BAYAR',1,NOW())
             ON DUPLICATE KEY UPDATE order_id=VALUES(order_id),status=VALUES(status),
                process=VALUES(process),user_id=VALUES(user_id),date=VALUES(date)`
        );
        await connection.query(
            `INSERT INTO payment (payment_id,order_id,store_id,payment_method,status,date,nominal)
             VALUES (1,1,1,'CASH','DP',NOW(),25000)
             ON DUPLICATE KEY UPDATE order_id=VALUES(order_id),store_id=VALUES(store_id),
                payment_method=VALUES(payment_method),status=VALUES(status),date=VALUES(date),nominal=VALUES(nominal)`
        );

        await connection.commit();
        const [counts] = await connection.query(
            `SELECT
                (SELECT COUNT(*) FROM stores WHERE store_id=1) AS stores,
                (SELECT COUNT(*) FROM users WHERE store_id=1 AND is_deleted=0) AS users,
                (SELECT COUNT(*) FROM categories WHERE store_id=1) AS categories,
                (SELECT COUNT(*) FROM products WHERE store_id=1) AS products,
                (SELECT COUNT(*) FROM finishings WHERE store_id=1) AS finishings,
                (SELECT COUNT(*) FROM orders WHERE store_id=1) AS orders,
                (SELECT COUNT(*) FROM product_variants WHERE store_id=1) AS variants,
                (SELECT COUNT(*) FROM product_package WHERE store_id=1) AS packages,
                (SELECT COUNT(*) FROM product_bundles WHERE store_id=1) AS bundles,
                (SELECT COUNT(*) FROM product_price_tiers WHERE store_id=1) AS priceTiers,
                (SELECT COUNT(*) FROM product_promotions WHERE store_id=1) AS promotions,
                (SELECT COUNT(*) FROM product_laser_conversion WHERE store_id=1) AS laserRules`
        );
        console.log(JSON.stringify({ seeded: counts[0], demoUsername: 'demo', demoPassword }));
    } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
    } finally {
        await connection.end();
    }
}

main().catch((error) => {
    console.error('Seed demo gagal:', error.code || error.message, error.sqlMessage || '');
    process.exitCode = 1;
});
