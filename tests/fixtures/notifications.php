<?php
if(getenv('MGO_NOTIFICATION_TEST')!=='1')exit(1);
$source=getenv('MGO_PHP_SOURCE');date_default_timezone_set('Asia/Jakarta');$_ENV['ENCRYPTION_KEY']=getenv('ENCRYPTION_KEY');$_ENV['BASE_PATH_UPLOAD']=getenv('MGO_PHP_TEST_UPLOAD');
require_once $source.'/functions/helpers.php';require_once $source.'/controllers/NotificationController.php';
$case=json_decode(getenv('MGO_CASE'),true,512,JSON_THROW_ON_ERROR);$db=new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));$db->set_charset('utf8mb4');
$GLOBALS['store_id']=8;$GLOBALS['user_id']=1;$_POST=$case['body']??[];$_GET=$case['query']??[];
if(($case['mode']??'')==='queue') {
 updateStoreCache(8,['notifications']); updateStoreCache(8,['notifications']); updateStoreCache(14,['products']);
 $property=new ReflectionProperty(AblyNotifications::class,'pending');$property->setAccessible(true);
 $queued=$property->getValue();$property->setValue(null,[]);echo json_encode($queued,JSON_THROW_ON_ERROR);exit;
}
if(($case['mode']??'')==='orders_queue') {
 updateStoreCache(8,['orders']); updateOrderTrigger(8,101); updateStoreCache(8,['orders']); updateStoreCache(14,['orders']);
 $orders=new ReflectionProperty(AblyNotifications::class,'orders');$orders->setAccessible(true);
 $notifications=new ReflectionProperty(AblyNotifications::class,'pending');$notifications->setAccessible(true);
 $queued=['orders'=>$orders->getValue(),'notifications'=>$notifications->getValue()];
 $orders->setValue(null,[]);$notifications->setValue(null,[]);echo json_encode($queued,JSON_THROW_ON_ERROR);exit;
}
ob_start();register_shutdown_function(function(){$body=ob_get_clean();echo json_encode(['status'=>http_response_code()?:200,'body'=>json_decode($body,true,512,JSON_THROW_ON_ERROR)],JSON_THROW_ON_ERROR);});
$result=(new NotificationController($db))->{$case['handler']}();if($result!==null)echo json_encode(['success'=>true,'message'=>'Success','data'=>$result],JSON_THROW_ON_ERROR);
