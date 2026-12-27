module.exports = (bindings) => (req, res, next) => {
    for (const [param, key] of Object.entries(bindings.body || {}))
        req.body = { ...(req.body || {}), [key]: req.params[param] };
    for (const [param, key] of Object.entries(bindings.query || {}))
        req.query = { ...(req.query || {}), [key]: req.params[param] };
    return next();
};
