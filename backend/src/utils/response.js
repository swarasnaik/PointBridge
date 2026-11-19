/**
 * sendSuccess: the one place that shapes successful JSON responses.
 * Every success looks like: { success: true, message: "...", data: {...} }
 */
function sendSuccess(res, statusCode, message, data = {}) {
  return res.status(statusCode).json({ success: true, message, data });
}

module.exports = { sendSuccess };
