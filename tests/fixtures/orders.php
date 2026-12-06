<?php
if (getenv('MGO_ORDER_TEST') !== '1') exit(1);
$source=getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY']=getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD']=getenv('MGO_PHP_TEST_UPLOAD');
date_default_timezone_set('Asia/Jakarta');
require_once $source . '/functions/helpers.php';
require_once $source . '/api/core/Response.php';
require_once $source . '/models/Setting.php';
$case=json_decode(getenv('MGO_CASE')?:'{}',true,512,JSON_THROW_ON_ERROR);
if(($case['mode']??'')==='decrypt'){echo json_encode(['id'=>startEnk('dek',$case['value'])]);exit;}
$koneksi=new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id']=$case['store']??8;$GLOBALS['role']=$case['role']??'ADMIN';$GLOBALS['user_id']=$case['user']??1;
$_GET=$case['query']??[];$_POST=$case['body']??[];
require_once $source.'/controllers/OrderController.php';
if(($case['mode']??'')==='obsolete'){echo json_encode(['implemented'=>method_exists(OrderController::class,'delete')]);exit;}
$controller=new OrderController($koneksi);
if(($case['mode']??'')==='prepare'){
  $method=new ReflectionMethod(OrderController::class,'_prepareItemData');$method->setAccessible(true);
  try{echo json_encode(['item'=>$method->invoke($controller,$case['body'],$GLOBALS['store_id'],true)],JSON_THROW_ON_ERROR);}catch(Throwable $e){echo json_encode(['error'=>$e->getMessage()]);}exit;
}
ob_start();register_shutdown_function(function(){
  $body=ob_get_clean();$decoded=trim($body)===''?null:json_decode($body,true,512,JSON_THROW_ON_ERROR);
  echo json_encode(['status'=>http_response_code()?:200,'body'=>$decoded],JSON_THROW_ON_ERROR);
});
$result=$controller->{$case['handler']}();
if($result!==null)echo json_encode(['success'=>true,'message'=>'Success','data'=>$result],JSON_THROW_ON_ERROR);
