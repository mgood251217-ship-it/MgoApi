<?php
if (getenv('MGO_CENTER_TEST') !== '1' || getenv('DB_NAME') !== 'mgo_product_test') exit(1);
date_default_timezone_set('Asia/Jakarta');
$_ENV['ENCRYPTION_KEY'] = getenv('ENCRYPTION_KEY');
$source = getenv('MGO_PHP_SOURCE');
require_once $source . '/../center/controllers/DashboardController.php';
require_once $source . '/../center/controllers/LoginActivityController.php';
require_once $source . '/../center/controllers/AdministratorAccessController.php';
require_once $source . '/../center/controllers/HelpdeskController.php';
session_start();
$_SESSION['center_api_token'] = getenv('MGO_CENTER_TOKEN');
$case = json_decode(getenv('MGO_CASE'), true, 512, JSON_THROW_ON_ERROR);
$_GET = $case['query'] ?? [];
switch ($case['module']) {
    case 'dashboard': $data = (new DashboardController())->getIndexData(); break;
    case 'login-activity': $data = (new LoginActivityController())->getData(); break;
    case 'helpdesk': $data = (new HelpdeskController())->getTickets(); break;
    case 'permissions':
        $access = new AdministratorAccessController();
        $data = ['definitions' => $access::definitions(), 'permissions' => $access->permissionsFor(12)];
        break;
    default: exit(1);
}
echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
