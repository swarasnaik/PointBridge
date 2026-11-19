const { parseInrToPaise, paiseToInrString } = require('../../src/utils/money');

describe('parseInrToPaise', () => {
  test.each([
    ['500', 50000],
    ['499.5', 49950],
    ['499.50', 49950],
    ['0.01', 1],
    ['0', 0],
    [500, 50000],
    [499.5, 49950],
  ])('accepts %p as %p paise', (input, expected) => {
    expect(parseInrToPaise(input)).toBe(expected);
  });

  test.each([
    ['-5'],
    ['1e3'],
    ['12.345'],
    ['abc'],
    ['1,000'],
    [''],
    ['0.1+0.2'],
    [1.005],
    [Number.NaN],
    [Number.POSITIVE_INFINITY],
    [null],
    [undefined],
    [{}],
  ])('rejects %p', (input) => {
    expect(parseInrToPaise(input)).toBeNull();
  });

  test('formats paise back to a rupee string', () => {
    expect(paiseToInrString(49950)).toBe('499.50');
    expect(paiseToInrString(50000)).toBe('500.00');
    expect(paiseToInrString(7)).toBe('0.07');
  });
});
