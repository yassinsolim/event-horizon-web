import { expect, it } from 'vitest';
import { formatClock, formatHourAboard, formatNumber } from '../ui/format';

it('formats clocks', () => {
  expect(formatClock(3661)).toBe('01:01:01');
  expect(formatClock(86_400 * 3 + 5)).toBe('3d 00:00:05');
  expect(formatClock(31_557_600 * 2)).toBe('2y 0d 00:00:00');
  expect(formatClock(Infinity)).toBe('\u221e');
});

it('says what an hour aboard costs', () => {
  expect(formatHourAboard(1)).toBe('1 h');
  expect(formatHourAboard(1.2)).toBe('1 h 12 min');
  expect(formatHourAboard(61_362)).toBe('7 years');
  expect(formatHourAboard(Infinity)).toBe('forever');
});

it('never prints NaN or a hyphen for minus', () => {
  expect(formatNumber(-1.5, 2)).toBe('\u22121.50');
  expect(formatNumber(NaN, 2)).toBe('\u221e');
});
