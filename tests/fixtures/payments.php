<?php
// Koneksi hanya ke instance MariaDB sementara milik runner, tanpa connect.php production.
if (getenv('MGO_PAYMENT_TEST') !== '1') exit(1);
$source=getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY']=getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD']=getenv('MGO_PHP_TEST_UPLOAD');
date_default_timezone_set('Asia/Jakarta');
require_once $source.'/functions/helpers.php';
require_once $source.'/api/core/Response.php';
$case=json_decode(getenv('MGO_CASE')?:'{}',true,512,JSON_THROW_ON_ERROR);
$koneksi=new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id']=$case['store']??8;
$_POST=$case['body']??[];$_GET=$case['query']??[];
require_once $source.'/controllers/PaymentController.php';
if(($case['mode']??'')==='obsolete'){
  echo json_encode(['update'=>method_exists(PaymentController::class,'update'),'delete'=>method_exists(PaymentController::class,'delete')]);exit;
}
if(($case['mode']??'')==='refresh'){
  $result=(new FinanceController($koneksi))->refreshFinance($GLOBALS['store_id'],$case['date']);echo $result;exit;
}
if(($case['mode']??'')==='model'){
  $model=new Payment($koneksi);$args=$case['args']??[];
  if(in_array($case['method'],['createPayment','updatePayment','addTfImage'],true))$args[0]=(object)$args[0];
  $value=$model->{$case['method']}(...$args);$result=['value'=>$value];
  if($case['method']==='createPayment')$result['payment_id']=$args[0]->payment_id??null;
  echo json_encode($result,JSON_THROW_ON_ERROR);exit;
}
ob_start();register_shutdown_function(function(){
  $body=ob_get_clean();echo json_encode(['status'=>http_response_code()?:200,'body'=>json_decode($body,true,512,JSON_THROW_ON_ERROR)],JSON_THROW_ON_ERROR);
});
$controller=new PaymentController($koneksi);$result=$controller->{$case['handler']}();
if($result!==null)echo json_encode(['success'=>true,'message'=>'Success','data'=>$result],JSON_THROW_ON_ERROR);
