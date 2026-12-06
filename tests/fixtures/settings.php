<?php
// Fixture memanggil PHP asli dengan database dan file versi sementara.
if (getenv('MGO_SETTING_TEST') !== '1') exit(1);
$source = getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY'] = getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD'] = getenv('MGO_PHP_TEST_UPLOAD');
require_once $source . '/functions/helpers.php';
require_once $source . '/api/core/Response.php';
$case = json_decode(getenv('MGO_CASE') ?: '{}', true, 512, JSON_THROW_ON_ERROR);
$koneksi = new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['user_id'] = $case['user'] ?? 1;
if (($case['handler'] ?? '') !== 'appVersion') $GLOBALS['store_id'] = 8;
$_POST = $case['body'] ?? [];
// Hanya lokasi file versi yang dialihkan; logika PHP asli tidak diubah.
$code = file_get_contents($source . '/controllers/SettingController.php');
$code = str_replace('$filePath = __DIR__ . \'/version.json\';', '$filePath = getenv("MGO_TEST_VERSION_FILE");', $code, $count);
if ($count !== 1) throw new RuntimeException('Lokasi version.json pada sumber PHP berubah.');
$code = str_replace('__DIR__', var_export($source . '/controllers', true), $code);
eval('?>' . $code);
if (($case['mode'] ?? '') === 'model') {
    $model = new Setting($koneksi);
    $args = $case['args'] ?? [];
    if ($case['method'] === 'create') $args[0] = (object)$args[0];
    echo json_encode(['value'=>$model->{$case['method']}(...$args)],JSON_THROW_ON_ERROR); exit;
}
if (($case['mode'] ?? '') === 'obsolete') {
    echo json_encode(['implemented'=>method_exists(SettingController::class, 'test')]); exit;
}
ob_start();
register_shutdown_function(function() {
    $body = ob_get_clean();
    echo json_encode(['status'=>http_response_code() ?: 200,'body'=>json_decode($body,true,512,JSON_THROW_ON_ERROR)],JSON_THROW_ON_ERROR);
});
$controller = new SettingController($koneksi);
$controller->{$case['handler']}();
