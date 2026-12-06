<?php
// Fixture ini hanya boleh dijalankan oleh runner MariaDB terisolasi.
if (getenv('MGO_STORE_TEST') !== '1') exit(1);
$source = getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY'] = getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD'] = getenv('MGO_PHP_TEST_UPLOAD');
require_once $source . '/functions/helpers.php';
require_once $source . '/api/core/Response.php';
$case = json_decode(getenv('MGO_CASE') ?: '{}', true, 512, JSON_THROW_ON_ERROR);
$koneksi = new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id'] = $case['store'] ?? 8; $GLOBALS['role'] = 'ADMIN';
if (PHP_SAPI !== 'cli-server') {
    $_GET = $case['query'] ?? []; $_POST = $case['body'] ?? [];
    ob_start();
    register_shutdown_function(function() {
        $body = ob_get_clean();
        echo json_encode(['status'=>http_response_code() ?: 200,'body'=>json_decode($body,true,512,JSON_THROW_ON_ERROR)],JSON_THROW_ON_ERROR);
    });
}
require_once $source . '/controllers/StoreController.php';
$controller = new StoreController($koneksi);
$handler = PHP_SAPI === 'cli-server' ? 'storeLogo' : $case['handler'];
$controller->{$handler}();
