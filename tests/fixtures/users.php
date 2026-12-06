<?php
// Hanya runner yang membuat MariaDB terpisah boleh menjalankan fixture ini.
if (getenv('MGO_USERS_TEST') !== '1') exit(1);
$source = getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY'] = getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD'] = getenv('MGO_PHP_TEST_UPLOAD');
$_ENV['BASE_URL_UPLOAD'] = getenv('BASE_URL_UPLOAD');
require_once $source . '/functions/helpers.php';
require_once $source . '/functions/userProduction.php';
$case = json_decode(getenv('MGO_CASE') ?: '{}', true, 512, JSON_THROW_ON_ERROR);
if (($case['mode'] ?? '') === 'production') {
    try { $value = requestedProductionSections($case['input'], $case['role'], $case['previous'], $case['available']);
        echo json_encode(['value'=>$value]);
    } catch (InvalidArgumentException $e) { echo json_encode(['error'=>$e->getMessage()]); }
    exit;
}
if (($case['mode'] ?? '') === 'password') {
    echo json_encode(['valid'=>password_verify($case['plain'], $case['hash'])]); exit;
}
$koneksi = new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id'] = $case['store'] ?? 8;
$GLOBALS['storeName'] = 'CABANG'; $GLOBALS['role'] = 'ADMIN';
if (PHP_SAPI === 'cli-server') {
    $handler = 'update';
} else {
    $_POST = $case['body'] ?? []; $_GET = $case['query'] ?? [];
    $handler = $case['handler'];
}
require_once $source . '/controllers/UserController.php';
$controller = new UserController($koneksi);
$result = $controller->{$handler}();
if ($result !== null) echo json_encode(['success'=>true,'message'=>'Success','data'=>$result],JSON_THROW_ON_ERROR);
