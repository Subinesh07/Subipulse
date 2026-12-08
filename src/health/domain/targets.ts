import type { Targets } from './types';

export type Sex = 'male' | 'female';
export type Activity = 'light' | 'moderate' | 'active' | 'very';
export type Goal = 'lose' | 'maintain' | 'gain';

export interface BodyDetails {
  weightKg: number;
  heightCm: number;
  age: number;
  sex: Sex;
  activity: Activity;
  goal: Goal;
}

export const ACTIVITY: Record<Activity, { factor: number; label: string; hint: string }> = {
  light: { factor: 1.375, label: 'Light', hint: 'Desk job or classes, 1–3 workouts a week' },
  moderate: { factor: 1.55, label: 'Moderate', hint: 'Desk job or classes + 4–6 gym/run sessions a week — most people who train are here' },
  active: { factor: 1.725, label: 'Active', hint: 'On your feet most of the day (walking job, sport) + daily training' },
  very: { factor: 1.9, label: 'Very active', hint: 'Physical labour or athlete training twice a day' },
};
export const GOAL: Record<Goal, { delta: number; label: string }> = {
  lose: { delta: -400, label: 'Lose fat' },
  maintain: { delta: 0, label: 'Maintain' },
  gain: { delta: 300, label: 'Lean gain' },
};

/** Mifflin-St Jeor resting energy (kcal/day). */
export function bmr(d: Pick<BodyDetails, 'weightKg' | 'heightCm' | 'age' | 'sex'>): number {
  return 10 * d.weightKg + 6.25 * d.heightCm - 5 * d.age + (d.sex === 'male' ? 5 : -161);
}

export interface TargetCalc {
  targets: Targets;
  bmr: number;
  tdee: number;
  bmi: number;
}

const r10 = (x: number) => Math.round(x / 10) * 10;
const r5 = (x: number) => Math.round(x / 5) * 5;

/**
 * Daily targets from body details. Sources:
 * energy — Mifflin-St Jeor × activity factor; protein — 1.4–1.8 g/kg for people doing resistance training (ISSN);
 * fat — 27 % of energy; carbs — the rest; fibre — 14 g per 1000 kcal; water — 35 ml/kg;
 * sodium ≤ 2000 mg (WHO); sugar ≤ 10 % and saturated fat ≤ 10 % of energy (WHO);
 * iron, calcium, magnesium, zinc, vitamins A, C, D, B12 and folate — ICMR-NIN 2020 RDA; potassium — 3500 mg (WHO).
 * Sleep and weight-goal targets are kept from `keep`.
 */
export function calcTargets(d: BodyDetails, keep: Pick<Targets, 'sleepMin' | 'sleepMax' | 'weightMin' | 'weightMax'>): TargetCalc {
  const rest = bmr(d);
  const tdee = rest * ACTIVITY[d.activity].factor;
  const kcal = Math.min(6000, Math.max(1200, r10(tdee + GOAL[d.goal].delta)));
  const proteinMin = Math.round(d.weightKg * 1.4);
  const proteinMax = Math.round(d.weightKg * 1.8);
  const fat = Math.round((kcal * 0.27) / 9);
  const carbs = Math.max(0, r5((kcal - ((proteinMin + proteinMax) / 2) * 4 - fat * 9) / 4));
  const male = d.sex === 'male';
  return {
    bmr: Math.round(rest),
    tdee: Math.round(tdee),
    bmi: Math.round((d.weightKg / (d.heightCm / 100) ** 2) * 10) / 10,
    targets: {
      kcal,
      proteinMin,
      proteinMax,
      carbs,
      fat,
      waterMl: Math.min(6000, Math.max(1500, Math.round((d.weightKg * 35) / 250) * 250)),
      fiber: Math.round((kcal / 1000) * 14),
      sodiumMax: 2000,
      sugarMax: Math.round((kcal * 0.1) / 4),
      satFatMax: Math.round((kcal * 0.1) / 9),
      iron: male ? 19 : 29,
      calcium: 1000,
      potassium: 3500,
      vitC: male ? 80 : 65,
      magnesium: male ? 440 : 370,
      zinc: male ? 17 : 13.2,
      vitA: male ? 1000 : 840,
      folate: male ? 300 : 220,
      vitB12: 2.5,
      vitD: 15,
      sleepMin: keep.sleepMin,
      sleepMax: keep.sleepMax,
      weightMin: keep.weightMin,
      weightMax: keep.weightMax,
    },
  };
}

export function validDetails(d: Partial<BodyDetails>): d is BodyDetails {
  return (
    typeof d.weightKg === 'number' && d.weightKg >= 30 && d.weightKg <= 250 &&
    typeof d.heightCm === 'number' && d.heightCm >= 120 && d.heightCm <= 230 &&
    typeof d.age === 'number' && d.age >= 14 && d.age <= 90 &&
    !!d.sex && !!d.activity && !!d.goal
  );
}
