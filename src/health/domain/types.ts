// SubiPulse — Health domain types. Pure TypeScript, no framework imports.

export const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snacks', dinner: 'Dinner' };

/** Units: g for macros/fiber/sugar/satFat, mg for sodium/iron/calcium/potassium/vitC. */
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
}
export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'sodium', 'iron', 'calcium', 'potassium', 'vitC'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, iron: 0, calcium: 0, potassium: 0, vitC: 0 };

export type FoodSource = 'photo' | 'search' | 'barcode' | 'quick' | 'saved';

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
  weightMin: number;
  weightMax: number;
}

/**
 * Defaults: protein, weight and sleep come from the owner's 2027 training plan.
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
  weightMin: 69,
  weightMax: 70,
};
