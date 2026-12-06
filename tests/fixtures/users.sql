CREATE TABLE users (
  user_id INT PRIMARY KEY, name VARCHAR(100), username VARCHAR(100), password VARCHAR(255),
  role VARCHAR(30), initial VARCHAR(20), picture VARCHAR(255) DEFAULT '', store_id INT,
  production_sections TEXT DEFAULT NULL, is_deleted INT DEFAULT 0
);
INSERT INTO users VALUES
(1,'ADMIN','admin','old-hash','ADMIN','AD','',8,'',0),
(2,'OPERATOR','operator','old-hash','USER','OP','old.png',8,'',0),
(3,'PRODUKSI LAMA','produksi1','old-hash','PRODUKSI','P1','',8,NULL,0),
(4,'PRODUKSI DEFAULT','produksi2','old-hash','PRODUKSI','P2','',8,'',0),
(5,'PRODUKSI SUBLIM','produksi3','old-hash','PRODUKSI','P3','',8,'SUBLIM',0),
(6,'SETTING','setting','old-hash','SETTING','ST','',8,'IGNORED',0),
(7,'PRODUKSI LEGACY','produksi4','old-hash','PRODUKSI','P4','',8,'INDOOR,DTF',0),
(8,'DIHAPUS','deleted','old-hash','USER','D','',8,'',1),
(9,'TOKO LAIN','other','old-hash','MANAGER','M','other.png',14,'',0);
