/**
 * Central error handling. Every error leaves through here, so responses look the same
 * and no stack traces or secrets reach the client.
 */
const ApiError = require('../utils/ApiError');
const { config } = require('../config/env');

function notFound(req, res) {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
}

// Express recognises error handlers by their 4-argument signature, so `next` must stay.
// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Request body is not valid JSON' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request body is too large' });
  }

  if (error instanceof ApiError) {
    const body = { success: false, message: error.message };
    if (error.details !== undefined) body.details = error.details;
    return res.status(error.statusCode).json(body);
  }

  // Unknown error: log it for the developer, but tell the client nothing specific.
  console.error(`[${req.method} ${req.originalUrl}]`, config.env === 'production' ? error.message : error);
  return res.status(500).json({ success: false, message: 'Internal server error' });
}

module.exports = { notFound, errorHandler };
