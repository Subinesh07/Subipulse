import { z } from 'zod';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { PLAN, type PlanDay, type PlanItem } from '../data/plan';
import { askGemini, VisionError, type AnalyzeOptions } from './vision';

/** A training plan the user uploaded. Always 7 days, Monday (1) … Sunday (7); missing days are rest days. */
export interface TrainingPlan { name: string; notes?: string; importedAt: string; days: PlanDay[] }

export const TRAINING_KEY = 'trainingPlan';
const UNITS = ['reps', 'sec', 'min', 'm', 'reps each'] as const;
const TYPES = ['strength', 'run', 'intervals', 'circuit', 'rest'] as const;

const itemSchema = z.object({
  id: z.string().min(1).max(80),
  group: z.string().max(40),
  name: z.string().min(1).max(80),
  sets: z.number().int().min(1).max(12),
  repsMin: z.number().min(0).max(10000),
  repsMax: z.number().min(0).max(10000),
  unit: z.enum(UNITS),
  kind: z.enum(['strength', 'timed', 'mobility']),
  note: z.string().max(200).optional(),
});
const daySchema = z.object({ day: z.number().int().min(1).max(7), title: z.string().min(1).max(60), short: z.string().min(1).max(10), type: z.enum(TYPES), note: z.string().max(300).optional(), items: z.array(itemSchema).max(30) });
const planSchema = z.object({ name: z.string().min(1).max(80), notes: z.string().max(1000).optional(), importedAt: z.string(), days: z.array(daySchema).length(7) });

export async function getTrainingPlan(): Promise<TrainingPlan | null> {
  const row = await db.settings.get(TRAINING_KEY);
  const p = planSchema.safeParse(row?.value);
  return p.success ? (p.data as TrainingPlan) : null;
}
export async function saveTrainingPlan(p: TrainingPlan) {
  await db.settings.put({ key: TRAINING_KEY, value: planSchema.parse(p) });
}
export async function removeTrainingPlan() {
  await db.settings.delete(TRAINING_KEY);
}

/** The plan in use: the uploaded one, else the built-in sample 6-day plan. */
export function usePlanDays(): { days: PlanDay[]; name: string; custom: boolean } {
  const p = useLiveQuery(getTrainingPlan, []);
  return p ? { days: p.days, name: p.name, custom: true } : { days: PLAN, name: 'Sample 6-day athletic plan', custom: false };
}
export function pickDay(days: readonly PlanDay[], day: number): PlanDay {
  return days.find((d) => d.day === day) ?? restDay(day);
}

export function restDay(day: number): PlanDay {
  return { day, title: 'Rest & recovery', short: 'Rest', type: 'rest', note: 'Light walking and stretching only.', items: [] };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const MOBILITY = /stretch|mobility|yoga|foam|warm.?up|cool.?down/i;
const RUN = /run|jog|walk|sprint|cycle|cycling|swim|rowing|cardio/i;

function makeItem(day: number, idx: number, x: { name: string; group?: string; sets?: number; repsMin?: number; repsMax?: number; unit?: string; note?: string }): PlanItem {
  const unitRaw = (x.unit ?? 'reps').toLowerCase();
  const unit: PlanItem['unit'] = /each|per side|per leg|per arm/.test(unitRaw) ? 'reps each' : /^s|sec/.test(unitRaw) ? 'sec' : /^min/.test(unitRaw) ? 'min' : /^(m|km|meter|metre)/.test(unitRaw) ? 'm' : 'reps';
  let repsMin = Math.max(0, Math.round(x.repsMin ?? 0));
  let repsMax = Math.max(0, Math.round(x.repsMax ?? repsMin));
  if (/^km/.test(unitRaw)) { repsMin *= 1000; repsMax *= 1000; }
  if (repsMax < repsMin) [repsMin, repsMax] = [repsMax, repsMin];
  if (!repsMin && !repsMax) { repsMin = 8; repsMax = 12; }
  const group = (x.group?.trim() || (MOBILITY.test(x.name) ? 'Mobility' : RUN.test(x.name) ? 'Cardio' : 'Strength')).slice(0, 40);
  const kind: PlanItem['kind'] = MOBILITY.test(x.name) || /mobility/i.test(group) ? 'mobility' : unit === 'sec' || unit === 'min' || unit === 'm' ? 'timed' : 'strength';
  return {
    id: `u${day}-${slug(x.name) || 'ex'}-${idx}`,
    group,
    name: x.name.trim().slice(0, 80),
    sets: Math.min(12, Math.max(1, Math.round(x.sets ?? 1))),
    repsMin,
    repsMax,
    unit,
    kind,
    ...(x.note?.trim() ? { note: x.note.trim().slice(0, 200) } : {}),
  };
}

function finishDay(day: number, title: string, items: PlanItem[], note?: string, type?: string): PlanDay {
  if (!items.length && (!title || /rest|off|recovery/i.test(title))) return { ...restDay(day), ...(title ? { title: title.slice(0, 60) } : {}) };
  const t: PlanDay['type'] = (TYPES as readonly string[]).includes(type ?? '') ? (type as PlanDay['type']) : items.length && items.every((i) => i.kind !== 'strength') && items.some((i) => RUN.test(i.name)) ? (/interval|sprint/i.test(title) ? 'intervals' : 'run') : /circuit|hiit/i.test(title) ? 'circuit' : items.length ? 'strength' : 'rest';
  const cleanTitle = (title || items.map((i) => i.group).filter((g, i, a) => a.indexOf(g) === i).slice(0, 3).join(' + ') || 'Workout').slice(0, 60);
  return { day, title: cleanTitle, short: (cleanTitle.split(/[\s+&,/-]+/)[0] ?? 'Day').slice(0, 8), type: t, ...(note ? { note: note.slice(0, 300) } : {}), items };
}

function fillWeek(days: PlanDay[]): PlanDay[] {
  return [1, 2, 3, 4, 5, 6, 7].map((n) => days.find((d) => d.day === n) ?? restDay(n));
}

// ---------------------------------------------------------------- Gemini

export const TRAINING_PROMPT = `You read gym / workout / running plans. Extract the plan exactly as written.
- Return the week as days 1..7 (1 = Monday … 7 = Sunday). If the plan says "Day 1, Day 2…" without weekdays, Day N = day N. Leave out rest days or mark them "type":"rest" with no exercises.
- For each day: "title" (e.g. "Chest + triceps", "Easy run"), "type" one of strength | run | intervals | circuit | rest, optional "note".
- For each exercise: "name", "group" (muscle group or Cardio / Mobility / Core), "sets" (1 if not given), "reps_min", "reps_max" (same number if one value), "unit" one of reps | sec | min | m | reps each, optional "note" (tempo, rest time, weight, "each side").
  Examples: "Bench press 4x8-10" → sets 4, reps 8–10, reps. "Plank 3 x 45s" → sets 3, 45–45, sec. "Run 25 min" → sets 1, 25–25, min. "Lunges 3x12 each leg" → reps each.
Respond ONLY with JSON: {"name":"short plan title","notes":"","days":[{"day":1,"title":"","type":"strength","note":"","exercises":[{"name":"","group":"","sets":3,"reps_min":8,"reps_max":12,"unit":"reps","note":""}]}]}
If this is not a workout plan, return {"days":[]}.`;

const num = z.coerce.number().min(0).max(100000).catch(0);
const rawEx = z.object({ name: z.string().trim().min(1).max(80), group: z.string().max(40).optional().catch(undefined), sets: num, reps_min: num, reps_max: num, unit: z.string().max(20).catch('reps'), note: z.string().max(200).optional().catch(undefined) });
const rawDay = z.object({ day: num, title: z.string().max(60).catch(''), type: z.string().max(20).catch(''), note: z.string().max(300).optional().catch(undefined), exercises: z.array(z.unknown()).max(40).catch([]) });

export function parseTrainingReply(text: string): TrainingPlan {
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let raw: unknown;
  try {
    raw = JSON.parse(cleaned);
  } catch {
    throw new VisionError('The AI reply was not readable. Try again.', 'parse');
  }
  const top = z.object({ name: z.string().max(80).optional().catch(undefined), notes: z.string().max(1000).optional().catch(undefined), days: z.array(z.unknown()).max(14) }).safeParse(raw);
  if (!top.success) throw new VisionError('The AI reply was incomplete. Try again.', 'parse');
  const days: PlanDay[] = [];
  for (const d0 of top.data.days) {
    const d = rawDay.safeParse(d0);
    if (!d.success) continue;
    const n = Math.round(d.data.day);
    if (n < 1 || n > 7 || days.some((x) => x.day === n)) continue;
    const items = d.data.exercises.flatMap((e0, i) => {
      const e = rawEx.safeParse(e0);
      return e.success ? [makeItem(n, i, { name: e.data.name, group: e.data.group, sets: e.data.sets || 1, repsMin: e.data.reps_min, repsMax: e.data.reps_max || e.data.reps_min, unit: e.data.unit, note: e.data.note })] : [];
    });
    days.push(finishDay(n, d.data.title.trim(), items, d.data.note?.trim() || undefined, d.data.type === 'rest' && items.length ? undefined : d.data.type));
  }
  if (!days.some((d) => d.items.length)) throw new VisionError('No exercises found. Is this a workout plan? Try a clearer photo or paste the text.', 'parse');
  return { name: top.data.name?.trim() || 'My training plan', notes: top.data.notes?.trim() || undefined, importedAt: new Date().toISOString(), days: fillWeek(days) };
}

export async function readTrainingWithGemini(input: { text?: string; file?: { base64: string; mimeType: string } }, apiKey: string, model: string, opts: AnalyzeOptions = {}): Promise<TrainingPlan> {
  const parts: unknown[] = [{ text: TRAINING_PROMPT }];
  if (input.file) parts.push({ inline_data: { mime_type: input.file.mimeType, data: input.file.base64 } });
  if (input.text?.trim()) parts.push({ text: `The plan:\n${input.text.trim().slice(0, 12000)}` });
  const r = await askGemini(parts, apiKey, model, { timeoutMs: 60_000, totalBudgetMs: 100_000, ...opts });
  return parseTrainingReply(r.text);
}

// ---------------------------------------------------------------- offline typed plan

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/**
 * Offline reading. Example:
 *   Monday: Chest + triceps
 *   Bench press 4x8-10
 *   Plank 3x45 sec
 *   Tuesday: Easy run
 *   Run 25 min
 *   Sunday: Rest
 * "Day 1 … Day 7" also works (Day 1 = Monday).
 */
export function parseTypedTraining(text: string): { plan: TrainingPlan | null; problems: string[] } {
  const problems: string[] = [];
  const days: PlanDay[] = [];
  let cur: { day: number; title: string; items: PlanItem[] } | null = null;
  const close = () => {
    if (cur && !days.some((d) => d.day === cur!.day)) days.push(finishDay(cur.day, cur.title, cur.items));
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^[\s\-•*·]+/, '').trim();
    if (!line) continue;
    const head = line.match(/^(?:(mon|tue|wed|thu|fri|sat|sun)[a-z]*|day\s*(\d))\s*[:\-–—]?\s*(.*)$/i);
    if (head && !/\d+\s*(x|×|sets?)/i.test(head[3] ?? '')) {
      close();
      const n = head[1] ? WEEKDAYS.indexOf(head[1].toLowerCase()) + 1 : Number(head[2]);
      cur = n >= 1 && n <= 7 ? { day: n, title: (head[3] ?? '').trim(), items: [] } : null;
      continue;
    }
    if (!cur) cur = { day: 1, title: '', items: [] };
    const sr = line.match(/^(.*?)[\s:\-–—,]+(\d+)\s*(?:x|×|sets?\s*(?:of|x)?)\s*(\d+)(?:\s*[-–to]+\s*(\d+))?\s*([a-z ]+)?$/i);
    const dur = line.match(/^(.*?)[\s:\-–—,]+(\d+(?:\.\d+)?)(?:\s*[-–to]+\s*(\d+(?:\.\d+)?))?\s*(min|mins|minutes|sec|secs|seconds|s|km|m|meters|metres)\b(.*)$/i);
    if (sr && sr[1]!.trim()) {
      cur.items.push(makeItem(cur.day, cur.items.length, { name: sr[1]!.trim(), sets: Number(sr[2]), repsMin: Number(sr[3]), repsMax: Number(sr[4] ?? sr[3]), unit: (sr[5] ?? 'reps').trim() || 'reps' }));
    } else if (dur && dur[1]!.trim()) {
      cur.items.push(makeItem(cur.day, cur.items.length, { name: dur[1]!.trim(), sets: 1, repsMin: Number(dur[2]), repsMax: Number(dur[3] ?? dur[2]), unit: dur[4]!, note: dur[5]?.trim() || undefined }));
    } else if (/rest|off/i.test(line) && !cur.items.length) {
      cur.title ||= 'Rest';
    } else {
      problems.push(line);
    }
  }
  close();
  if (!days.some((d) => d.items.length)) return { plan: null, problems };
  return { plan: { name: 'My training plan', importedAt: new Date().toISOString(), days: fillWeek(days) }, problems: problems.map((p) => `${p} (no sets/reps or time)`) };
}
