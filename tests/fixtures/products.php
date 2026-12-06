<?php
// Hanya dipanggil runner terisolasi; tidak membaca connect.php/.env production.
if (getenv('MGO_PRODUCT_TEST') !== '1') exit(1);
$source = getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY'] = getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD'] = getenv('MGO_PHP_TEST_UPLOAD');
require_once $source . '/functions/helpers.php';
$case = json_decode(getenv('MGO_CASE') ?: '{}', true, 512, JSON_THROW_ON_ERROR);
if (($case['mode'] ?? '') === 'helpers') {
    require_once $source . '/functions/productStock.php';
    require_once $source . '/functions/productPrices.php';
    echo json_encode(['cents'=>array_map(function($value){$cents=moneyCents($value);return $cents===null?null:(string)$cents;},$case['values']),
        'stock'=>array_map('productStockValue',$case['values']), 'price'=>array_map(function($value){return productPriceValues(['price'=>$value]);},$case['values'])],JSON_THROW_ON_ERROR); exit;
}
if (($case['mode'] ?? '') === 'cookies') {
    $user = ['user_id'=>'1','username'=>'test','name'=>'Test','initial'=>'T','store_id'=>'8','role'=>'ADMIN','foto'=>'','store_name'=>'CABANG','store_address'=>'','store_logo'=>''];
    $cookies = ['user_id'=>'user_user_id','username'=>'user_username','name'=>'user_name','initial'=>'user_initial','store_id'=>'user_store_id','role'=>'user_role','foto'=>'user_foto','store_name'=>'store_name','store_address'=>'store_address','store_logo'=>'store_logo'];
    $encrypted = []; $header = [];
    foreach ($user as $key=>$value) { $encrypted[$key]=startEnk('enk',$value); $header[]= $cookies[$key].'='.rawurlencode($encrypted[$key]); }
    $header[]='user_auth_sig='.authCookieSignature($encrypted);
    echo json_encode(['header'=>implode('; ',$header),'session'=>'user|'.serialize($encrypted)],JSON_THROW_ON_ERROR); exit;
}
$koneksi = new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id'] = 8; $GLOBALS['role'] = 'ADMIN';
$_GET = $case['query'] ?? []; $_POST = $case['body'] ?? []; $_SERVER['REQUEST_METHOD'] = $case['method'] ?? 'GET';
require_once $source . '/controllers/ProductController.php';
$controller = new ProductController($koneksi);
$result = $controller->{$case['handler']}();
if ($result !== null) echo json_encode(['success'=>true,'message'=>'Success','data'=>$result], JSON_THROW_ON_ERROR);
