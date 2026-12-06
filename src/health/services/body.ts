import { z } from 'zod';
import { db } from '../data/db';
import { toLocalDate } from '../domain/dates';
import { POSES, type BodyPhoto, type Pose, type RunLog, type SetLog } from '../domain/types';

const now = () => new Date().toISOString();

export async function addWater(ml: number, date = toLocalDate()) {
  const v = z.number().int().min(50).max(2000).parse(ml);
  await db.water.add({ id: crypto.randomUUID(), date, ml: v, createdAt: now() });
}
export async function undoLastWater(date = toLocalDate()) {
  const last = (await db.water.where('date').equals(date).toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
  if (last) await db.water.delete(last.id);
}

export async function setSleep(hours: number, date = toLocalDate()) {
  const h = z.number().min(0).max(16).parse(hours);
  const existing = await db.sleep.where('date').equals(date).first();
  await db.sleep.put({ id: existing?.id ?? crypto.randomUUID(), date, hours: h, createdAt: now() });
}

export async function addWeight(kg: number, date = toLocalDate()) {
  const v = z.number().min(30).max(250).parse(kg);
  const existing = await db.weights.where('date').equals(date).first();
  await db.weights.put({ id: existing?.id ?? crypto.randomUUID(), date, kg: Math.round(v * 10) / 10, createdAt: now() });
}

const setSchema = z.object({
  planDay: z.number().int().min(1).max(7),
  exerciseId: z.string().min(1),
  setIndex: z.number().int().min(0).max(20),
  reps: z.number().int().min(0).max(500),
  weightKg: z.number().min(0).max(500),
});

/** Log (or overwrite) one set of an exercise for a date. */
export async function logSet(input: z.input<typeof setSchema>, date = toLocalDate()): Promise<SetLog> {
  const p = setSchema.parse(input);
  const existing = (await db.sets.where('[date+exerciseId]').equals([date, p.exerciseId]).toArray()).find((s) => s.setIndex === p.setIndex);
  const row: SetLog = { id: existing?.id ?? crypto.randomUUID(), date, createdAt: existing?.createdAt ?? now(), ...p };
  await db.sets.put(row);
  return row;
}
export const deleteSet = (id: string) => db.sets.delete(id);

export async function logRun(planDay: number, durationSec: number, completed: boolean, date = toLocalDate()): Promise<RunLog> {
  const row: RunLog = { id: crypto.randomUUID(), date, planDay, durationSec: Math.max(0, Math.round(durationSec)), completed, createdAt: now() };
  await db.runs.add(row);
  return row;
}

/** Save (or replace) the photo for a pose on a date. `dataUrl` must be an image data URL. */
export async function saveBodyPhoto(pose: Pose, dataUrl: string, date = toLocalDate()): Promise<BodyPhoto> {
  z.enum(POSES).parse(pose);
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl)) throw new Error('Not an image');
  if (dataUrl.length > 3_000_000) throw new Error('Photo too large');
  const existing = await db.photos.where('[date+pose]').equals([date, pose]).first();
  const latestWeight = (await db.weights.orderBy('date').reverse().first())?.kg;
  const row: BodyPhoto = { id: existing?.id ?? crypto.randomUUID(), date, pose, dataUrl, weightKg: latestWeight, createdAt: now() };
  await db.photos.put(row);
  return row;
}
export const deleteBodyPhoto = (id: string) => db.photos.delete(id);

/** Dates that have at least one progress photo, newest first. */
export async function photoDates(): Promise<string[]> {
  const all = await db.photos.orderBy('date').reverse().toArray();
  return [...new Set(all.map((p) => p.date))];
}
