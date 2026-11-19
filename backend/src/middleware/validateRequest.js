const { validationResult } = require('express-validator');
const ApiError = require('../utils/ApiError');

/**
 * Turns express-validator errors into one 400 response listing each problem.
 * Put it AFTER the validation rules and AFTER the authentication middleware.
 */
function validateRequest(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const details = result.array().map((problem) => ({
    field: problem.path,
    message: problem.msg,
  }));
  return next(new ApiError(400, 'Validation failed', details));
}

module.exports = validateRequest;
