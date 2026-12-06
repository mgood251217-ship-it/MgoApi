<?php
if (getenv('MGO_REPORT_TEST') !== '1') exit(1);
$source=getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY']=getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD']=getenv('MGO_PHP_TEST_UPLOAD');
$_ENV['BASE_URL_UPLOAD']=getenv('BASE_URL_UPLOAD');
date_default_timezone_set('Asia/Jakarta');
require_once $source.'/functions/helpers.php';
require_once $source.'/controllers/ReportController.php';
$case=json_decode(getenv('MGO_CASE')?:'{}',true,512,JSON_THROW_ON_ERROR);
$koneksi=new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id']=$case['store']??8;$GLOBALS['role']=$case['role']??'ADMIN';$GLOBALS['storeName']=$case['name']??'CABANG';
$_GET=$case['query']??[];
if(($case['mode']??'')==='model'){
 $class=$case['class']??'Report';$model=new $class($koneksi);
 echo json_encode(['value'=>$model->{$case['method']}(...($case['args']??[]))],JSON_THROW_ON_ERROR);exit;
}
$controller=new ReportController($koneksi);
echo json_encode(['success'=>true,'message'=>'Success','data'=>$controller->{$case['handler']}()],JSON_THROW_ON_ERROR);
