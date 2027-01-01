const UNITS: [number, string, string][] = [[31_557_600, 'year', 'years'], [86_400, 'day', 'days'], [3600, 'h', 'h'], [60, 'min', 'min'], [1, 's', 's']];

/** Elapsed time as years, days and a clock. */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds)) return '\u221e';
  const total = Math.floor(seconds);
  const years = Math.floor(total / 31_557_600);
  const days = Math.floor((total % 31_557_600) / 86_400);
  const rest = (total % 31_557_600) % 86_400;
  const two = (n: number) => String(n).padStart(2, '0');
  const clock = `${two(Math.floor(rest / 3600))}:${two(Math.floor((rest % 3600) / 60))}:${two(Math.floor(rest % 60))}`;
  return `${years ? `${years}y ` : ''}${years || days ? `${days}d ` : ''}${clock}`;
}

/** A duration in its two largest units. */
export function formatDuration(duration: number): string {
  const seconds = Math.max(1, Math.round(duration));
  const i = UNITS.findIndex(([size]) => seconds >= size);
  const [size, one, many] = UNITS[i];
  const whole = Math.floor(seconds / size);
  const parts = [`${whole} ${whole === 1 ? one : many}`];
  const next = UNITS[i + 1];
  const rest = next ? Math.floor((seconds % size) / next[0]) : 0;
  if (rest) parts.push(`${rest} ${rest === 1 ? next[1] : next[2]}`);
  return parts.join(' ');
}

/** How long passes far away in one hour aboard. */
export const formatHourAboard = (dilation: number): string =>
  !Number.isFinite(dilation) || dilation > 1e9 ? 'forever' : formatDuration(3600 * dilation);

/** Fixed digits, a real minus sign, and ∞ for a clock at the horizon. */
export function formatNumber(value: number, digits: number): string {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e6) return value < 0 ? '\u2212\u221e' : '\u221e';
  return value.toFixed(digits).replace('-', '\u2212');
}
