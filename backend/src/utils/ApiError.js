/**
 * ApiError: an error that already knows which HTTP status code to send.
 * Throw it anywhere in services or controllers; errorHandler turns it into JSON.
 */
class ApiError extends Error {
  constructor(statusCode, message, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

module.exports = ApiError;
