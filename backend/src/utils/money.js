/**
 * Money helpers. ALL money inside the backend is an integer number of PAISE
 * (1 INR = 100 paise). Integers avoid floating-point errors such as 0.1 + 0.2 !== 0.3.
 */

// Up to 9 digits before the decimal point and up to 2 after it: "500", "499.5", "499.50".
const AMOUNT_PATTERN = /^\d{1,9}(\.\d{1,2})?$/;

/**
 * Converts an INR amount (string or number) into integer paise.
 * Returns null for anything invalid: negatives, exponents ("1e3"), more than 2 decimals,
 * NaN, Infinity, empty strings, or objects.
 * Example: "499.50" -> 49950
 */
function parseInrToPaise(value) {
  let text;
  if (typeof value === 'number') {
    // String(1.005) is "1.005", which is rejected below, so binary rounding never slips through.
    text = String(value);
  } else if (typeof value === 'string') {
    text = value.trim();
  } else {
    return null;
  }

  if (!AMOUNT_PATTERN.test(text)) return null;

  const [rupees, fraction = ''] = text.split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Formats integer paise for display. Example: 49950 -> "499.50" */
function paiseToInrString(paise) {
  const rupees = Math.floor(paise / 100);
  const remainder = paise % 100;
  return `${rupees}.${String(remainder).padStart(2, '0')}`;
}

module.exports = { parseInrToPaise, paiseToInrString };
