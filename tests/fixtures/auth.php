<?php
if(getenv('MGO_AUTH_TEST')!=='1')exit(1);
require_once getenv('MGO_PHP_SOURCE').'/functions/DesktopLoginTicket.php';
$db=new mysqli('127.0.0.1','root',getenv('DB_PASS'),'mgo_product_test',(int)getenv('DB_PORT'));
$db->set_charset('utf8mb4');$case=json_decode(getenv('MGO_CASE'),true,512,JSON_THROW_ON_ERROR);
$model=new DesktopLoginTicket($db,getenv('MGO_TICKET_FILE'));
if($case['mode']==='issue')$result=$model->issue(11,8,$case['user']??null);
else $result=$model->consume($case['ticket']);
echo json_encode($result,JSON_THROW_ON_ERROR);
