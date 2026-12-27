const asyncHandler = require('../middleware/asyncHandler');

const methods = ['get', 'post', 'put', 'patch', 'delete', 'all'];

function asyncRouter(router) {
    for (const method of methods) {
        const register = router[method].bind(router);
        router[method] = (path, ...handlers) => {
            const last = handlers.length - 1;
            if (last >= 0) {
                const handler = handlers[last];
                handlers[last] = Array.isArray(handler)
                    ? handler.map((item) => asyncHandler(item))
                    : asyncHandler(handler);
            }
            return register(path, ...handlers);
        };
    }
    return router;
}

module.exports = asyncRouter;
