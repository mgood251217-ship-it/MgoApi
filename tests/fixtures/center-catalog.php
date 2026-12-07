<?php
if (getenv('MGO_CENTER_TEST') !== '1' || getenv('DB_NAME') !== 'mgo_product_test') exit(1);
date_default_timezone_set('Asia/Jakarta');
$_ENV['ENCRYPTION_KEY'] = getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD'] = getenv('MGO_PHP_TEST_UPLOAD');
$_ENV['BASE_URL_UPLOAD'] = getenv('BASE_URL_UPLOAD');
$source = getenv('MGO_PHP_SOURCE');
require_once $source . '/../center/functions/helpers.php';
session_start();
$_SESSION['admin_logged_in'] = [
    'administrator_id' => startEnk('enk', '1'),
    'username' => startEnk('enk', 'admin1'),
    'access' => startEnk('enk', 'ALL')
];
$db = new mysqli('127.0.0.1', 'root', getenv('DB_PASS'), 'mgo_product_test', (int)getenv('DB_PORT'));
$db->set_charset('utf8mb4');
$case = json_decode(getenv('MGO_CASE'), true, 512, JSON_THROW_ON_ERROR);
$_GET = $case['query'] ?? [];
spl_autoload_register(function ($class) use ($source) {
    foreach (['/controllers/', '/models/'] as $folder) {
        $file = $source . $folder . $class . '.php';
        if (is_file($file)) { require_once $file; return; }
    }
});
$classes = ['products'=>'ProductController','product-variants'=>'VariantController','package-prices'=>'PackagePriceController','laser-conversions'=>'LaserConversionController','product-bundles'=>'BundleController'];
$class=$classes[$case['module']]??null;
if(!$class)exit(1);
require_once $source . '/../center/controllers/' . $class . '.php';
$controller=new $class($db);
$data=$case['module']==='products'?$controller->getIndexData('ALL'):$controller->getData();
echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
