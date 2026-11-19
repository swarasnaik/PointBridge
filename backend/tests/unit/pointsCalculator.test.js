const { calculatePoints, calculateRedemptionValuePaise } = require('../../src/utils/pointsCalculator');
const ApiError = require('../../src/utils/ApiError');

describe('calculatePoints (default rule: INR 20 = 1 point, floor)', () => {
  test.each([
    ['INR 100', 10000, 5],
    ['INR 200', 20000, 10],
    ['INR 500', 50000, 25],
    ['INR 1,000', 100000, 50],
  ])('%s earns the agreed points', (_label, amountPaise, expected) => {
    expect(calculatePoints(amountPaise)).toBe(expected);
  });

  test('leftover money rounds DOWN: INR 549 earns 27 points (27.45 units)', () => {
    expect(calculatePoints(54900)).toBe(27);
  });

  test('INR 19.99 earns nothing (less than one unit)', () => {
    expect(calculatePoints(1999)).toBe(0);
  });

  test('INR 20.00 earns exactly 1 point', () => {
    expect(calculatePoints(2000)).toBe(1);
  });

  test('INR 999.99 earns 49 points, not 50', () => {
    expect(calculatePoints(99999)).toBe(49);
  });

  test('INR 39.99 earns 1 point, not 2', () => {
    expect(calculatePoints(3999)).toBe(1);
  });

  test.each([
    [0],
    [-100],
    [1.5],
    [Number.NaN],
    [Number.POSITIVE_INFINITY],
    ['500'],
  ])('rejects invalid amount %p with a 400 error', (amount) => {
    expect(() => calculatePoints(amount)).toThrow(ApiError);
    try {
      calculatePoints(amount);
    } catch (error) {
      expect(error.statusCode).toBe(400);
    }
  });

  test('accepts a custom rule (INR 5 = 3 points)', () => {
    expect(calculatePoints(5000, { spendPaisePerUnit: 500, pointsPerUnit: 3 })).toBe(30);
  });
});

describe('calculateRedemptionValuePaise (separate from the earning rule)', () => {
  test('25 points at the default INR 1 per point is INR 25 (2500 paise)', () => {
    expect(calculateRedemptionValuePaise(25)).toBe(2500);
  });
});
