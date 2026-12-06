import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { addDays } from '../domain/dates';
import { getAi, getProfile, getReminders, getTargets } from '../services/settings';

export function useSettings() {
  return useLiveQuery(async () => {
    const [targets, profile, ai, reminders] = await Promise.all([getTargets(), getProfile(), getAi(), getReminders()]);
    return { targets, profile, ai, reminders };
  }, []);
}

export function useDay(date: string) {
  return useLiveQuery(async () => {
    const [logs, water, sleep] = await Promise.all([
      db.foodLogs.where('date').equals(date).sortBy('createdAt'),
      db.water.where('date').equals(date).toArray(),
      db.sleep.where('date').equals(date).first(),
    ]);
    return { logs, waterMl: water.reduce((s, w) => s + w.ml, 0), sleep };
  }, [date]);
}

export function useRange(today: string, days: number) {
  return useLiveQuery(async () => {
    const from = addDays(today, -(days - 1));
    const [logs, water, sleep, weights, sets, runs] = await Promise.all([
      db.foodLogs.where('date').between(from, today, true, true).toArray(),
      db.water.where('date').between(from, today, true, true).toArray(),
      db.sleep.where('date').between(from, today, true, true).toArray(),
      db.weights.orderBy('date').toArray(),
      db.sets.toArray(),
      db.runs.where('date').between(from, today, true, true).toArray(),
    ]);
    return { logs, water, sleep, weights, sets, runs };
  }, [today, days]);
}
