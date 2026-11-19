/**
 * Validation rules shared by several routes. Defining them once keeps the rules consistent.
 */
const { body, param } = require('express-validator');
const { normalizeAddress } = require('../utils/ethAddress');
const { parseInrToPaise } = require('../utils/money');

/** Wraps an express-validator chain so it accepts only valid Ethereum addresses. */
const addressRule = (chain) => chain.custom((value) => {
  if (!normalizeAddress(value)) throw new Error('must be a valid Ethereum wallet address');
  return true;
});

const walletInBody = (field) => addressRule(body(field));
const walletInParam = (field) => addressRule(param(field));

const idParam = (field = 'id') => param(field)
  .isInt({ min: 1 })
  .withMessage('must be a positive integer');

/** Accepts "500", "499.5" or "499.50" (and numbers like 499.5). Rejects zero, negatives and exponents. */
const amountInrRule = () => body('amountInr').custom((value) => {
  if (!parseInrToPaise(value)) {
    throw new Error('must be a positive INR amount with at most 2 decimals, for example "500" or "499.50"');
  }
  return true;
});

module.exports = { walletInBody, walletInParam, idParam, amountInrRule };
