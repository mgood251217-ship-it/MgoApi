CREATE TABLE users(user_id INT PRIMARY KEY,store_id INT,role VARCHAR(30),is_deleted INT DEFAULT 0);
INSERT INTO users VALUES(1,8,'ADMIN',0),(2,8,'USER',0),(3,14,'MANAGER',0),(4,99,'ADMIN',0);
CREATE TABLE stores(store_id INT PRIMARY KEY,name VARCHAR(100),address TEXT,logo TEXT,phone VARCHAR(50),administrator INT,is_active INT);
INSERT INTO stores VALUES(8,'CABANG SUMBER','ALAMAT SUMBER','logo.png','081234',1,1),
(14,'CABANG Z','ALAMAT Z','other.png','085678',2,1),(25,'CABANG A','ALAMAT A','',NULL,3,0);
CREATE TABLE machine(machine_id INT PRIMARY KEY AUTO_INCREMENT,store_id INT,name VARCHAR(100),type VARCHAR(30));
INSERT INTO machine VALUES(10,8,'Mesin Z','OUTDOOR'),(11,8,'Mesin A','INDOOR'),(12,8,'Mesin B','INDOOR'),(20,14,'Mesin Cabang Lain','DTF');
