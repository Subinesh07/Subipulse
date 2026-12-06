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
