import type { LocalDate } from './types';

export function toLocalDate(d: Date = new Date()): LocalDate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function parseDate(date: LocalDate): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
}
export function addDays(date: LocalDate, days: number): LocalDate {
  const d = parseDate(date);
  d.setDate(d.getDate() + days);
  return toLocalDate(d);
}
export function lastNDates(today: LocalDate, n: number): LocalDate[] {
  return Array.from({ length: n }, (_, i) => addDays(today, -(n - 1 - i)));
}
/** Monday = 1 … Sunday = 7, matching the plan's Day 1 … Day 7. */
export function planDayFor(date: LocalDate): number {
  const js = parseDate(date).getDay(); // 0 = Sunday
  return js === 0 ? 7 : js;
}
export function weekdayShort(date: LocalDate): string {
  return parseDate(date).toLocaleDateString('en-IN', { weekday: 'short' });
}
