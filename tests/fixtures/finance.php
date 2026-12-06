<?php
if (getenv('MGO_FINANCE_TEST') !== '1') exit(1);
$source=getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY']=getenv('ENCRYPTION_KEY');
$_ENV['BASE_PATH_UPLOAD']=getenv('MGO_PHP_TEST_UPLOAD');
$_ENV['BASE_URL_UPLOAD']=getenv('BASE_URL_UPLOAD');
date_default_timezone_set('Asia/Jakarta');
require_once $source.'/functions/helpers.php';
require_once $source.'/api/core/Response.php';
$case=json_decode(getenv('MGO_CASE')?:'{}',true,512,JSON_THROW_ON_ERROR);
$koneksi=new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$GLOBALS['store_id']=$case['store']??8;$GLOBALS['role']=$case['role']??'ADMIN';$GLOBALS['storeName']=$case['name']??'CABANG';
if(PHP_SAPI!=='cli-server'){$_POST=$case['body']??[];$_GET=$case['query']??[];}
else {$GLOBALS['store_id']=(int)($_GET['store']??8);$GLOBALS['storeName']=$_GET['name']??'CABANG';}
require_once $source.'/controllers/FinanceController.php';
if(($case['mode']??'')==='obsolete'){
  echo json_encode(array_map(function($method){return method_exists(FinanceController::class,$method);},['updateIncome','deleteIncome','updateExpenditure','deleteExpenditure']));exit;
}
if(($case['mode']??'')==='model'){
  $model=new Finance($koneksi);$args=$case['args']??[];
  if(in_array($case['method'],['create_tf','saveDailyFinance','createIncome','createExpenditure','updateIncome','updateExpenditure'],true))$args[0]=(object)$args[0];
  echo json_encode(['value'=>$model->{$case['method']}(...$args)],JSON_THROW_ON_ERROR);exit;
}
if(PHP_SAPI!=='cli-server'){
  ob_start();register_shutdown_function(function(){
    $body=ob_get_clean();echo json_encode(['status'=>http_response_code()?:200,'body'=>trim($body)===''?null:json_decode($body,true,512,JSON_THROW_ON_ERROR)],JSON_THROW_ON_ERROR);
  });
}
$controller=new FinanceController($koneksi);$handler=PHP_SAPI==='cli-server'?($_GET['handler']??'finance'):$case['handler'];
$result=$controller->{$handler}();
if($result!==null)echo json_encode(['success'=>true,'message'=>'Success','data'=>$result],JSON_THROW_ON_ERROR);
