class BusinessError extends Error {
    constructor(message) {
        super(message);
        this.business = true;
    }
}

module.exports = BusinessError;
