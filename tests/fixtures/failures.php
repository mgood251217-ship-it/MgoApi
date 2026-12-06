<?php
if(getenv('MGO_FAILURE_TEST')!=='1')exit(1);
$source=getenv('MGO_PHP_SOURCE');date_default_timezone_set('Asia/Jakarta');
$_ENV['ENCRYPTION_KEY']=getenv('ENCRYPTION_KEY');$_ENV['BASE_PATH_UPLOAD']=getenv('MGO_PHP_TEST_UPLOAD');$_ENV['BASE_URL_UPLOAD']=getenv('BASE_URL_UPLOAD');
require_once $source.'/controllers/FailureController.php';
$case=json_decode(getenv('MGO_CASE'),true,512,JSON_THROW_ON_ERROR);
$koneksi=new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id']=8;$GLOBALS['role']='ADMIN';$GLOBALS['storeName']='CABANG';$_GET=$case['query']??[];$_POST=$case['body']??[];
ob_start();register_shutdown_function(function(){ $body=ob_get_clean();echo json_encode(['status'=>http_response_code()?:200,'body'=>json_decode($body,true,512,JSON_THROW_ON_ERROR)],JSON_THROW_ON_ERROR);});
if($case['handler']==='reasons')$result=(new FailureReasonController($koneksi))->index();else $result=(new FailureController($koneksi))->{$case['handler']}();
if($result!==null)echo json_encode(['success'=>true,'message'=>'Success','data'=>$result],JSON_THROW_ON_ERROR);
