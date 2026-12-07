import { z } from 'zod';
import { db } from '../data/db';

export async function exportAll() {
  const [foodLogs, water, sleep, weights, sets, runs, savedMeals, customFoods, settings] = await Promise.all([
    db.foodLogs.toArray(), db.water.toArray(), db.sleep.toArray(), db.weights.toArray(), db.sets.toArray(),
    db.runs.toArray(), db.savedMeals.toArray(), db.customFoods.toArray(),
    db.settings.toArray().then((rows) => rows.filter((r) => r.key !== 'ai')), // never export the API key
  ]);
  return { app: 'SubiPulse', schemaVersion: 1, exportedAt: new Date().toISOString(), foodLogs, water, sleep, weights, sets, runs, savedMeals, customFoods, settings };
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

export async function foodLogCsv() {
  const logs = await db.foodLogs.orderBy('createdAt').toArray();
  return toCsv(logs.map((l) => ({ date: l.date, meal: l.meal, food: l.name, quantity: l.quantity, unit: l.unitLabel, ...Object.fromEntries(Object.entries(l.nutrients).map(([k, v]) => [k, Math.round(v * 10) / 10])), source: l.source })));
}

export async function deleteAll() {
  await db.transaction('rw', [db.foodLogs, db.water, db.sleep, db.weights, db.sets, db.runs, db.savedMeals, db.customFoods, db.settings, db.photos], async () => {
    await Promise.all([db.foodLogs.clear(), db.water.clear(), db.sleep.clear(), db.weights.clear(), db.sets.clear(), db.runs.clear(), db.savedMeals.clear(), db.customFoods.clear(), db.settings.clear(), db.photos.clear()]);
  });
}

const rows = z.array(z.record(z.string(), z.unknown())).default([]);
const backupSchema = z.object({
  app: z.literal('SubiPulse'),
  schemaVersion: z.number().int().min(1).max(1),
  foodLogs: rows, water: rows, sleep: rows, weights: rows, sets: rows, runs: rows,
  savedMeals: rows, customFoods: rows, settings: rows,
  photos: rows.optional(),
});

export interface RestoreReport { added: number; tables: Record<string, number> }

/**
 * Restores a SubiPulse backup (from any earlier 1.x version) by MERGING: rows are matched by id,
 * so restoring the same file twice changes nothing and nothing already on the phone is deleted.
 * The API key and first-run flag are never overwritten.
 */
export async function restoreBackup(json: string): Promise<RestoreReport> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('This file is not a SubiPulse backup (not valid JSON).');
  }
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) throw new Error('This file is not a SubiPulse backup, or it is from a newer version.');
  const b = parsed.data;
  const hasId = (r: Record<string, unknown>) => typeof r.id === 'string' && r.id.length > 0;
  const tables: Record<string, number> = {};
  await db.transaction('rw', [db.foodLogs, db.water, db.sleep, db.weights, db.sets, db.runs, db.savedMeals, db.customFoods, db.settings, db.photos], async () => {
    const put = async (name: string, table: { bulkPut: (r: never[]) => Promise<unknown> }, list: Record<string, unknown>[]) => {
      const valid = list.filter(hasId);
      if (valid.length) await table.bulkPut(valid as never[]);
      tables[name] = valid.length;
    };
    await put('food logs', db.foodLogs, b.foodLogs);
    await put('water', db.water, b.water);
    // sleep and weights are one-per-day: drop an older local row for the same date before adding.
    for (const r of b.sleep.filter(hasId)) await db.sleep.where('date').equals(String(r.date)).filter((x) => x.id !== r.id).delete();
    await put('sleep', db.sleep, b.sleep);
    for (const r of b.weights.filter(hasId)) await db.weights.where('date').equals(String(r.date)).filter((x) => x.id !== r.id).delete();
    await put('weights', db.weights, b.weights);
    await put('workout sets', db.sets, b.sets);
    await put('runs', db.runs, b.runs);
    await put('saved meals', db.savedMeals, b.savedMeals);
    await put('my foods', db.customFoods, b.customFoods);
    if (b.photos) await put('photos', db.photos, b.photos);
    const settings = b.settings.filter((r) => typeof r.key === 'string' && r.key !== 'ai' && r.key !== 'seeded');
    if (settings.length) await db.settings.bulkPut(settings as never[]);
    tables.settings = settings.length;
  });
  return { added: Object.values(tables).reduce((a, n) => a + n, 0), tables };
}
