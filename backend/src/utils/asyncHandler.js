/**
 * Express 4 does not catch errors thrown by async functions.
 * This wrapper passes any rejected promise to next(), so errorHandler can respond.
 */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = asyncHandler;
