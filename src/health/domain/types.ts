// SubiPulse — Health domain types. Pure TypeScript, no framework imports.

export const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snacks', dinner: 'Dinner' };

/**
 * Units: g for macros/fiber/sugar/satFat; mg for sodium, iron, calcium, potassium, vitamin C, magnesium, zinc;
 * µg for vitamin A (RAE), folate (DFE), vitamin B12 and vitamin D.
 */
export interface Nutrients {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  satFat: number;
  sodium: number;
  iron: number;
  calcium: number;
  potassium: number;
  vitC: number;
  magnesium: number;
  zinc: number;
  vitA: number;
  folate: number;
  vitB12: number;
  vitD: number;
}
export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'sodium', 'iron', 'calcium', 'potassium', 'vitC', 'magnesium', 'zinc', 'vitA', 'folate', 'vitB12', 'vitD'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, iron: 0, calcium: 0, potassium: 0, vitC: 0, magnesium: 0, zinc: 0, vitA: 0, folate: 0, vitB12: 0, vitD: 0 };

export type FoodSource = 'photo' | 'search' | 'barcode' | 'quick' | 'saved' | 'plan';

/** ISO local date "YYYY-MM-DD". */
export type LocalDate = string;

export interface FoodLog {
  id: string;
  date: LocalDate;
  meal: Meal;
  name: string;
  quantity: number;
  unitLabel: string;
  nutrients: Nutrients; // totals for this entry
  /** Photo estimates carry a ± range for calories. */
  kcalRange?: { low: number; high: number } | undefined;
  source: FoodSource;
  createdAt: string;
}

export interface WaterLog { id: string; date: LocalDate; ml: number; createdAt: string }
export interface SleepLog { id: string; date: LocalDate; hours: number; createdAt: string }
export interface WeightLog { id: string; date: LocalDate; kg: number; createdAt: string }

export interface SetLog {
  id: string;
  date: LocalDate;
  planDay: number;
  exerciseId: string;
  setIndex: number;
  reps: number;
  weightKg: number;
  createdAt: string;
}

export interface RunLog { id: string; date: LocalDate; planDay: number; durationSec: number; completed: boolean; createdAt: string }

export const POSES = ['front', 'side', 'back'] as const;
export type Pose = (typeof POSES)[number];
export const POSE_GUIDE: Record<Pose, string> = {
  front: 'Face the camera, feet hip-width, arms relaxed slightly away from the body.',
  side: 'Turn 90° to your right, arms by your sides, stand tall.',
  back: 'Face away from the camera, same stance as the front photo.',
};
/** Progress photo, downscaled JPEG stored as a data URL on this device only. */
export interface BodyPhoto { id: string; date: LocalDate; pose: Pose; dataUrl: string; weightKg?: number | undefined; createdAt: string }

export interface SavedMealItem { name: string; quantity: number; unitLabel: string; nutrients: Nutrients }
export interface SavedMeal { id: string; name: string; items: SavedMealItem[]; createdAt: string }

export interface Targets {
  kcal: number;
  proteinMin: number;
  proteinMax: number;
  carbs: number;
  fat: number;
  waterMl: number;
  sleepMin: number;
  sleepMax: number;
  fiber: number;
  sodiumMax: number;
  sugarMax: number;
  satFatMax: number;
  iron: number;
  calcium: number;
  potassium: number;
  vitC: number;
  magnesium: number;
  zinc: number;
  vitA: number;
  folate: number;
  vitB12: number;
  vitD: number;
  weightMin: number;
  weightMax: number;
}

/**
 * Starting values until the user enters weight, height and age (then targets are calculated). No weight goal by default.
 * Micronutrients are general adult-male reference values (approx. ICMR-NIN 2020 / WHO). All editable.
 */
export const DEFAULT_TARGETS: Targets = {
  kcal: 2300,
  proteinMin: 97,
  proteinMax: 125,
  carbs: 280,
  fat: 70,
  waterMl: 3000,
  sleepMin: 7,
  sleepMax: 9,
  fiber: 30,
  sodiumMax: 2000,
  sugarMax: 50,
  satFatMax: 22,
  iron: 19,
  calcium: 1000,
  potassium: 3500,
  vitC: 80,
  magnesium: 440,
  zinc: 17,
  vitA: 1000,
  folate: 300,
  vitB12: 2.5,
  vitD: 15,
  weightMin: 0,
  weightMax: 0,
};

/** Every tracked nutrient beyond calories and macros, with its daily target. `limit` = stay under it. */
export interface MicroInfo { key: NutrientKey; label: string; unit: 'g' | 'mg' | 'µg'; target: keyof Targets; limit?: boolean; why: string }
export const MICROS: readonly MicroInfo[] = [
  { key: 'fiber', label: 'Fibre', unit: 'g', target: 'fiber', why: 'Digestion, fullness, steady blood sugar' },
  { key: 'potassium', label: 'Potassium', unit: 'mg', target: 'potassium', why: 'Muscle contraction, balances sodium' },
  { key: 'calcium', label: 'Calcium', unit: 'mg', target: 'calcium', why: 'Bones and muscle function' },
  { key: 'iron', label: 'Iron', unit: 'mg', target: 'iron', why: 'Carries oxygen — low iron = tired runs' },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', target: 'magnesium', why: 'Muscle recovery, sleep, energy' },
  { key: 'zinc', label: 'Zinc', unit: 'mg', target: 'zinc', why: 'Immunity, testosterone, healing' },
  { key: 'vitA', label: 'Vitamin A', unit: 'µg', target: 'vitA', why: 'Eyes, skin, immunity' },
  { key: 'vitC', label: 'Vitamin C', unit: 'mg', target: 'vitC', why: 'Immunity; helps absorb iron from plants' },
  { key: 'vitD', label: 'Vitamin D', unit: 'µg', target: 'vitD', why: 'Bones, muscle — mostly from sunlight, little from food' },
  { key: 'vitB12', label: 'Vitamin B12', unit: 'µg', target: 'vitB12', why: 'Nerves and red blood cells — eggs, curd, meat' },
  { key: 'folate', label: 'Folate', unit: 'µg', target: 'folate', why: 'New cells and blood — dal, greens' },
  { key: 'sodium', label: 'Sodium', unit: 'mg', target: 'sodiumMax', limit: true, why: 'Mostly from salt — keep under the limit' },
  { key: 'sugar', label: 'Sugar', unit: 'g', target: 'sugarMax', limit: true, why: 'Includes natural sugar in fruit and milk' },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', target: 'satFatMax', limit: true, why: 'Ghee, butter, coconut, cream' },
];
