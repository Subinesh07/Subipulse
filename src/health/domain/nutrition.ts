import { NUTRIENT_KEYS, ZERO, type FoodLog, type Nutrients } from './types';

export function addNutrients(a: Nutrients, b: Nutrients): Nutrients {
  const out = { ...ZERO };
  // `?? 0`: entries saved by older versions don't have the newer micronutrients.
  for (const k of NUTRIENT_KEYS) out[k] = (a[k] ?? 0) + (b[k] ?? 0);
  return out;
}

export function scaleNutrients(n: Nutrients, factor: number): Nutrients {
  const out = { ...ZERO };
  for (const k of NUTRIENT_KEYS) out[k] = (n[k] ?? 0) * factor;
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

/** Display a micronutrient amount: whole numbers from 10 up, one decimal below (B12 and vitamin D are small). */
export function fmtAmount(value: number): string {
  const v = value ?? 0;
  if (v >= 10) return Math.round(v).toLocaleString('en-IN');
  return (Math.round(v * 10) / 10).toString();
}

/** Photo estimates: ±20% band around the model's estimate (typical error is 20–30%). */
export function estimateRange(kcal: number, spread = 0.2) {
  return { low: Math.round(kcal * (1 - spread)), high: Math.round(kcal * (1 + spread)) };
}

export function pct(value: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)));
}

/** Energy from macros (Atwater factors; fibre ≈ 2 kcal/g). */
export function atwaterKcal(n: Pick<Nutrients, 'protein' | 'carbs' | 'fat' | 'fiber'>): number {
  return 4 * n.protein + 4 * n.carbs + 9 * n.fat + 2 * n.fiber;
}

export interface SanityResult { per100: Nutrients; fixes: string[] }

/**
 * Makes AI / label values per 100 g physically possible before the app uses them:
 * - macros can't weigh more than the food (protein + carbs + fat + fibre ≤ 100 g per 100 g)
 * - energy must match the macros (≤ 900 kcal/100 g; if it disagrees by >20 %, the macro energy wins)
 * - sugar ≤ carbs, saturated fat ≤ fat; sodium, minerals and vitamin C capped at realistic maxima
 */
export function sanitizePer100(raw: Nutrients, opts: { fixEnergy?: boolean } = {}): SanityResult {
  const fixEnergy = opts.fixEnergy ?? true;
  const fixes: string[] = [];
  const n = { ...raw };
  for (const k of NUTRIENT_KEYS) if (!Number.isFinite(n[k]) || n[k] < 0) n[k] = 0;
  const mass = n.protein + n.carbs + n.fat + n.fiber;
  if (mass > 100) {
    const f = 100 / mass;
    n.protein *= f; n.carbs *= f; n.fat *= f; n.fiber *= f;
    fixes.push('macros scaled to fit 100 g');
  }
  if (n.sugar > n.carbs) { n.sugar = n.carbs; fixes.push('sugar capped at carbs'); }
  if (n.satFat > n.fat) { n.satFat = n.fat; fixes.push('saturated fat capped at fat'); }
  const atw = atwaterKcal(n);
  if (n.kcal <= 0 && atw > 0) { n.kcal = atw; fixes.push('calories calculated from macros'); }
  else if (fixEnergy && atw > 0 && Math.abs(n.kcal - atw) > Math.max(25, atw * 0.2)) {
    fixes.push(`calories corrected from ${Math.round(n.kcal)} to ${Math.round(atw)} to match the macros`);
    n.kcal = atw;
  }
  if (n.kcal > 900) { n.kcal = 900; fixes.push('calories capped at 900 per 100 g'); }
  const caps: [keyof Nutrients, number][] = [['sodium', 8000], ['iron', 60], ['calcium', 2000], ['potassium', 5000], ['vitC', 1000], ['magnesium', 800], ['zinc', 40], ['vitA', 30000], ['folate', 3000], ['vitB12', 100], ['vitD', 100]];
  for (const [k, max] of caps) if (n[k] > max) { n[k] = max; fixes.push(`${k} capped`); }
  return { per100: n, fixes };
}

/** Nutrients for `grams` of a food given per-100 g values. */
export function fromPer100(per100: Nutrients, grams: number): Nutrients {
  return scaleNutrients(per100, Math.max(0, grams) / 100);
}
