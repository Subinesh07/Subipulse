import { z } from 'zod';
import { db } from '../data/db';
import { DEFAULT_TARGETS, type Targets } from '../domain/types';
import { calcTargets, validDetails, type Activity, type Goal, type Sex } from '../domain/targets';

export interface Profile {
  name: string;
  heightCm: number | null;
  weightKg: number | null;
  age: number | null;
  sex: Sex;
  activity: Activity;
  goal: Goal;
  /** When on, daily targets are recalculated whenever these details change. */
  autoTargets: boolean;
  preferences: string[];
}

export interface AiSettings {
  geminiKey: string;
  geminiModel: string;
}

export interface Reminders {
  meals: boolean;
  water: boolean;
  sleep: boolean;
  sleepTime: string; // HH:MM
}

export const DEFAULT_PROFILE: Profile = {
  name: '',
  heightCm: null,
  weightKg: null,
  age: null,
  sex: 'male',
  activity: 'moderate',
  goal: 'maintain',
  autoTargets: true,
  preferences: [],
};
/** Fastest current model for reading a plate. Names change often — editable in Me → Photo AI. */
export const DEFAULT_AI: AiSettings = { geminiKey: '', geminiModel: 'gemini-3.5-flash-lite' };
/** Earlier versions saved this slower default; move those users to the fast one. */
const OLD_DEFAULT_MODELS = ['gemini-3.8-flash'];
export const DEFAULT_REMINDERS: Reminders = { meals: false, water: false, sleep: false, sleepTime: '22:45' };

async function get<T extends object>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return { ...fallback, ...((row?.value as Partial<T>) ?? {}) };
}
async function set(key: string, value: unknown) {
  await db.settings.put({ key, value });
}

const targetsSchema = z.object({
  kcal: z.number().min(1000).max(6000),
  proteinMin: z.number().min(20).max(300),
  proteinMax: z.number().min(20).max(350),
  carbs: z.number().min(0).max(900),
  fat: z.number().min(0).max(300),
  waterMl: z.number().min(500).max(8000),
  sleepMin: z.number().min(3).max(12),
  sleepMax: z.number().min(3).max(14),
  fiber: z.number().min(0).max(100),
  sodiumMax: z.number().min(500).max(6000),
  sugarMax: z.number().min(0).max(200),
  satFatMax: z.number().min(0).max(100),
  iron: z.number().min(0).max(100),
  calcium: z.number().min(0).max(3000),
  potassium: z.number().min(0).max(8000),
  vitC: z.number().min(0).max(1000),
  magnesium: z.number().min(0).max(1500),
  zinc: z.number().min(0).max(60),
  vitA: z.number().min(0).max(5000),
  folate: z.number().min(0).max(2000),
  vitB12: z.number().min(0).max(50),
  vitD: z.number().min(0).max(150),
  // 0 = no weight goal set
  weightMin: z.number().min(0).max(250),
  weightMax: z.number().min(0).max(250),
}).refine((t) => t.proteinMax >= t.proteinMin && t.sleepMax >= t.sleepMin && t.weightMax >= t.weightMin, 'Max must be ≥ min');

export const getTargets = () => get<Targets>('targets', DEFAULT_TARGETS);
export async function setTargets(t: Targets) {
  await set('targets', targetsSchema.parse(t));
}

export const getProfile = () => get<Profile>('profile', DEFAULT_PROFILE);
const profileSchema = z.object({
  name: z.string().trim().max(40),
  heightCm: z.number().min(120).max(230).nullable(),
  weightKg: z.number().min(30).max(250).nullable(),
  age: z.number().int().min(14).max(90).nullable(),
  sex: z.enum(['male', 'female']),
  activity: z.enum(['light', 'moderate', 'active', 'very']),
  goal: z.enum(['lose', 'maintain', 'gain']),
  autoTargets: z.boolean(),
  preferences: z.array(z.string().trim().min(1).max(40)).max(20),
});

/** Saves the profile; with auto targets on and complete details, recalculates the daily targets too. */
export async function setProfile(p: Profile) {
  const parsed = profileSchema.parse(p);
  await set('profile', parsed);
  if (parsed.autoTargets) await recalcTargets(parsed);
}

export async function recalcTargets(p?: Profile): Promise<boolean> {
  const profile = p ?? (await getProfile());
  const d = { weightKg: profile.weightKg ?? undefined, heightCm: profile.heightCm ?? undefined, age: profile.age ?? undefined, sex: profile.sex, activity: profile.activity, goal: profile.goal };
  if (!validDetails(d)) return false;
  const cur = await getTargets();
  await setTargets(calcTargets(d, cur).targets);
  return true;
}

export async function getAi(): Promise<AiSettings> {
  const a = await get<AiSettings>('ai', DEFAULT_AI);
  return OLD_DEFAULT_MODELS.includes(a.geminiModel) ? { ...a, geminiModel: DEFAULT_AI.geminiModel } : a;
}
export async function setAi(a: AiSettings) {
  await set('ai', z.object({ geminiKey: z.string().trim().max(200), geminiModel: z.string().trim().min(1).max(80) }).parse(a));
}

export const getReminders = () => get<Reminders>('reminders', DEFAULT_REMINDERS);
export async function setReminders(r: Reminders) {
  await set('reminders', z.object({ meals: z.boolean(), water: z.boolean(), sleep: z.boolean(), sleepTime: z.string().regex(/^\d{2}:\d{2}$/) }).parse(r));
}

const OLD_DEFAULT_PREFS = ['No milk', '2 eggs daily', 'Hostel food', 'Indian dishes', 'Budget friendly', 'Homemade protein balls'];

/**
 * Earlier versions came pre-filled with one person's details (name, food preferences, 69–70 kg goal).
 * Clear them once so everything is entered by the user. Values the user changed are kept.
 */
export async function clearOldPersonalDefaults() {
  if ((await db.settings.get('defaultsCleared'))?.value) return;
  const profileRow = await db.settings.get('profile');
  if (profileRow?.value) {
    const p = profileRow.value as Partial<Profile>;
    const prefsUnchanged = Array.isArray(p.preferences) && p.preferences.length === OLD_DEFAULT_PREFS.length && p.preferences.every((x, i) => x === OLD_DEFAULT_PREFS[i]);
    await db.settings.put({ key: 'profile', value: { ...p, ...(p.name === 'Subinesh' ? { name: '' } : {}), ...(prefsUnchanged ? { preferences: [] } : {}) } });
  }
  const tRow = await db.settings.get('targets');
  const t = tRow?.value as Partial<Targets> | undefined;
  if (t && t.weightMin === 69 && t.weightMax === 70) await db.settings.put({ key: 'targets', value: { ...t, weightMin: 0, weightMax: 0 } });
  // The old default activity ("Active", ×1.725) overestimates calories for most students and desk workers.
  // If the details were never filled in, the user never chose it — use Moderate.
  const p2 = (await db.settings.get('profile'))?.value as Partial<Profile> | undefined;
  if (p2 && !p2.weightKg && p2.activity === 'active') await db.settings.put({ key: 'profile', value: { ...p2, activity: 'moderate' } });
  await db.settings.put({ key: 'defaultsCleared', value: true });
}
