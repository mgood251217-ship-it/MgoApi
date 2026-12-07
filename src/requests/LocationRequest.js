function input(req) {
    return {
        store_id: req.user.store_id,
        latitude: req.body.latitude ?? null,
        longitude: req.body.longitude ?? null,
    };
}

module.exports = { input };
