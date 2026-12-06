<?php
if(getenv('MGO_DATASET_TEST')!=='1')exit(1);
$_ENV['BASE_PATH_UPLOAD']=getenv('MGO_PHP_TEST_UPLOAD');
require_once getenv('MGO_PHP_SOURCE').'/controllers/DatasetController.php';
$GLOBALS['store_id']=8;
(new DatasetController(null))->checkUpdate();
