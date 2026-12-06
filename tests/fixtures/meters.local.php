<?php
if (getenv('MGO_METER_LOCAL_TEST') !== '1') exit(1);
if (!in_array(getenv('DB_HOST'),['localhost','127.0.0.1','::1'],true) || getenv('DB_NAME') !== 'db_lokal') throw new RuntimeException('Hanya database lokal db_lokal.');
date_default_timezone_set('Asia/Jakarta');
$source=getenv('MGO_PHP_SOURCE');
$_ENV['ENCRYPTION_KEY']=getenv('ENCRYPTION_KEY');
require_once $source.'/controllers/MeterController.php';
$case=json_decode(getenv('MGO_CASE')?:'{}',true,512,JSON_THROW_ON_ERROR);
$koneksi=new mysqli(getenv('DB_HOST'),getenv('DB_USER'),getenv('DB_PASS'),getenv('DB_NAME'),(int)getenv('DB_PORT'));
$koneksi->set_charset('utf8mb4');
$koneksi->query('SET SESSION TRANSACTION READ ONLY');
$koneksi->begin_transaction();
$GLOBALS['store_id']=$case['store'];$_GET=$case['query']??[];
try {
 if(($case['mode']??'')==='helper'){
  $class=$case['class'];$model=new $class($koneksi);$result=$model->{$case['method']}(...($case['args']??[]));
 } elseif(($case['mode']??'')==='static') {
  $class=$case['class'];$result=$class::{$case['method']}(...($case['args']??[]));
 } else $result=(new MeterController($koneksi))->{$case['handler']}();
 echo json_encode($result,JSON_THROW_ON_ERROR|JSON_PRESERVE_ZERO_FRACTION);
} finally {$koneksi->rollback();$koneksi->close();}
