const { updateStoreCache, updateOrderTrigger } = require('./cacheHelpers');

module.exports = function publish(stores, modules, order = null) {
    let updated = true;
    for (const store of new Set(stores.filter((id) => Number(id) > 0))) {
        try {
            updateStoreCache(Number(store), modules);
            if (order) updateOrderTrigger(Number(store), order);
        } catch (error) {
            updated = false;
            console.error('Center cache:', error.code || error.name);
        }
    }
    return updated;
};
