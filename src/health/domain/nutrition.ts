import { NUTRIENT_KEYS, ZERO, type FoodLog, type Nutrients } from './types';

export function addNutrients(a: Nutrients, b: Nutrients): Nutrients {
  const out = { ...ZERO };
  for (const k of NUTRIENT_KEYS) out[k] = a[k] + b[k];
  return out;
}

export function scaleNutrients(n: Nutrients, factor: number): Nutrients {
  const out = { ...ZERO };
  for (const k of NUTRIENT_KEYS) out[k] = n[k] * factor;
  return out;
}

export function sumLogs(logs: readonly FoodLog[]): Nutrients {
  return logs.reduce((acc, l) => addNutrients(acc, l.nutrients), { ...ZERO });
}

/** Round for display: kcal & mg to whole numbers, grams to 1 decimal under 10. */
export function fmt(value: number, unit: 'kcal' | 'g' | 'mg' = 'g'): string {
  if (unit === 'kcal' || unit === 'mg') return Math.round(value).toLocaleString('en-IN');
  return value < 10 ? (Math.round(value * 10) / 10).toString() : Math.round(value).toString();
}

/** Photo estimates: ±20% band around the model's estimate (typical error is 20–30%). */
export function estimateRange(kcal: number, spread = 0.2) {
  return { low: Math.round(kcal * (1 - spread)), high: Math.round(kcal * (1 + spread)) };
}

export function pct(value: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)));
}
