const Input = require('./ManagementRequest');
function order(req) {
    return Input.id(
        req.params.orderId ?? req.query.order_id ?? req.body.order_id,
        'Order tidak valid.'
    );
}
function item(req) {
    return Input.id(req.params.id ?? req.body.order_item_id, 'ID item tidak valid.');
}
module.exports = { order, item };
