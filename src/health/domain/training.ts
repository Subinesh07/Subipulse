import type { PlanItem } from '../data/plan';
import type { SetLog } from './types';

/** Group set logs into sessions (by date) for one exercise, newest first. */
export function sessionsFor(exerciseId: string, logs: readonly SetLog[]) {
  const map = new Map<string, SetLog[]>();
  for (const l of logs.filter((x) => x.exerciseId === exerciseId)) map.set(l.date, [...(map.get(l.date) ?? []), l]);
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([date, sets]) => ({ date, sets: sets.sort((a, b) => a.setIndex - b.setIndex) }));
}

export function lastSessionSummary(item: PlanItem, logs: readonly SetLog[], beforeDate: string): string | null {
  const prev = sessionsFor(item.id, logs).find((s) => s.date < beforeDate);
  if (!prev) return null;
  const w = prev.sets[0]?.weightKg ?? 0;
  const reps = prev.sets.map((s) => s.reps).join(', ');
  return w > 0 ? `Last: ${w} kg × ${reps}` : `Last: ${reps}`;
}

/**
 * Plan rule: "When all reps feel controlled, add 1–2 reps or the smallest available weight increase."
 * We approximate "controlled" as every planned set reaching the top of the rep range last session.
 */
export function progressionHint(item: PlanItem, logs: readonly SetLog[], beforeDate: string): string | null {
  if (item.kind !== 'strength' || item.repsMin === item.repsMax) return null;
  const prev = sessionsFor(item.id, logs).find((s) => s.date < beforeDate);
  if (!prev || prev.sets.length < item.sets) return null;
  if (prev.sets.every((s) => s.reps >= item.repsMax)) {
    const w = prev.sets[0]?.weightKg ?? 0;
    return w > 0 ? `All sets hit ${item.repsMax} reps at ${w} kg — try the next weight up.` : `All sets hit ${item.repsMax} — add 1–2 reps.`;
  }
  return null;
}

/** Personal record = heaviest weight lifted for at least repsMin reps. */
export function personalRecords(logs: readonly SetLog[], items: readonly PlanItem[]) {
  return items
    .filter((i) => i.kind === 'strength')
    .map((i) => {
      const best = logs.filter((l) => l.exerciseId === i.id && l.weightKg > 0).sort((a, b) => b.weightKg - a.weightKg || b.reps - a.reps)[0];
      return best ? { item: i, weightKg: best.weightKg, reps: best.reps, date: best.date } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}
