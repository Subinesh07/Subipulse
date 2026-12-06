import { addDays, lastNDates, planDayFor } from './dates';
import { sumLogs } from './nutrition';
import type { FoodLog, LocalDate, SleepLog, Targets, WaterLog } from './types';

export interface Insight {
  id: string;
  tag: 'Protein' | 'Recovery' | 'Sodium' | 'Fiber' | 'Water' | 'Micronutrients' | 'Calories';
  title: string;
  body: string;
  action: string;
}

export interface WeekSummary {
  daysLogged: number;
  avg: ReturnType<typeof sumLogs>;
  proteinDays: number;
  avgSleep: number | null;
  avgWaterMl: number;
}

function avgOf(nums: number[]) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

/** Summarises the 7 days ending `today` (only days with food logged count toward averages). */
export function weekSummary(today: LocalDate, logs: readonly FoodLog[], sleep: readonly SleepLog[], water: readonly WaterLog[], t: Targets): WeekSummary {
  const days = lastNDates(today, 7);
  const perDay = days.map((d) => sumLogs(logs.filter((l) => l.date === d)));
  const logged = perDay.filter((n) => n.kcal > 0);
  const avg = logged.length
    ? (Object.fromEntries(Object.keys(logged[0]!).map((k) => [k, avgOf(logged.map((n) => n[k as keyof typeof n]))])) as unknown as ReturnType<typeof sumLogs>)
    : sumLogs([]);
  const sleepDays = sleep.filter((s) => days.includes(s.date));
  const waterByDay = days.map((d) => water.filter((w) => w.date === d).reduce((a, w) => a + w.ml, 0)).filter((ml) => ml > 0);
  return {
    daysLogged: logged.length,
    avg,
    proteinDays: logged.filter((n) => n.protein >= t.proteinMin).length,
    avgSleep: sleepDays.length ? avgOf(sleepDays.map((s) => s.hours)) : null,
    avgWaterMl: Math.round(avgOf(waterByDay)),
  };
}

/** Rule-based weekly insights from logged data. Needs at least 2 logged days to say anything. */
export function weeklyInsights(today: LocalDate, logs: readonly FoodLog[], sleep: readonly SleepLog[], water: readonly WaterLog[], t: Targets): Insight[] {
  const s = weekSummary(today, logs, sleep, water, t);
  if (s.daysLogged < 2) return [];
  const out: Insight[] = [];
  const days = lastNDates(today, 7);

  // Protein on rest vs training days
  const dayProtein = days
    .map((d) => ({ d, p: sumLogs(logs.filter((l) => l.date === d)).protein, rest: planDayFor(d) === 7 }))
    .filter((x) => x.p > 0);
  const rest = dayProtein.filter((x) => x.rest);
  const train = dayProtein.filter((x) => !x.rest);
  if (rest.length && rest.every((x) => x.p < t.proteinMin) && train.length) {
    out.push({
      id: 'protein-rest',
      tag: 'Protein',
      title: `Rest days drop to ~${Math.round(avgOf(rest.map((x) => x.p)))} g`,
      body: `Training days average ${Math.round(avgOf(train.map((x) => x.p)))} g. Rest days fall under your ${t.proteinMin} g floor, but muscles recover on those days too.`,
      action: 'Add 2 eggs or a protein-ball snack on rest days',
    });
  } else if (s.avg.protein < t.proteinMin) {
    out.push({
      id: 'protein-low',
      tag: 'Protein',
      title: `Protein averages ${Math.round(s.avg.protein)} g`,
      body: `Your plan aims for ${t.proteinMin}–${t.proteinMax} g a day. You reached it on ${s.proteinDays} of ${s.daysLogged} logged days.`,
      action: 'Add one protein item to the meal you skip most',
    });
  }

  if (s.avgSleep !== null && s.avgSleep < t.sleepMin) {
    const h = Math.floor(s.avgSleep);
    const m = Math.round((s.avgSleep - h) * 60);
    out.push({
      id: 'sleep',
      tag: 'Recovery',
      title: 'Sleep is your biggest lever',
      body: `You averaged ${h} h ${m} m. Your plan targets ${t.sleepMin}–${t.sleepMax} h — it calls sleep the biggest recovery opportunity.`,
      action: 'Turn on the sleep wind-down reminder',
    });
  }

  const saltyDays = days.filter((d) => sumLogs(logs.filter((l) => l.date === d)).sodium > t.sodiumMax).length;
  if (saltyDays >= 2) {
    out.push({
      id: 'sodium',
      tag: 'Sodium',
      title: `Over the sodium limit on ${saltyDays} days`,
      body: `Daily limit is about ${t.sodiumMax.toLocaleString('en-IN')} mg. Restaurant and hostel gravies are usually the cause.`,
      action: 'Drink an extra glass of water and pick dry sides',
    });
  }

  if (s.avg.fiber < t.fiber * 0.7) {
    out.push({
      id: 'fiber',
      tag: 'Fiber',
      title: `Fibre averages ${Math.round(s.avg.fiber)} g`,
      body: `Target is about ${t.fiber} g. Fruit, sprouts, dal and vegetables close the gap quickly.`,
      action: 'Add a guava or a bowl of sprouts daily',
    });
  }

  if (s.avgWaterMl > 0 && s.avgWaterMl < t.waterMl * 0.7) {
    out.push({
      id: 'water',
      tag: 'Water',
      title: `Water averages ${(s.avgWaterMl / 1000).toFixed(1)} L`,
      body: `Target is ${(t.waterMl / 1000).toFixed(1)} L — more on training days.`,
      action: 'Keep a bottle at your desk and log each refill',
    });
  }
  void addDays;
  return out;
}

export interface MicroGap { key: 'fiber' | 'vitC' | 'iron' | 'calcium' | 'potassium'; label: string; value: number; target: number; unit: 'g' | 'mg' }

export function microGaps(s: WeekSummary, t: Targets): MicroGap[] {
  return [
    { key: 'fiber', label: 'Fibre', value: s.avg.fiber, target: t.fiber, unit: 'g' },
    { key: 'vitC', label: 'Vitamin C', value: s.avg.vitC, target: t.vitC, unit: 'mg' },
    { key: 'iron', label: 'Iron', value: s.avg.iron, target: t.iron, unit: 'mg' },
    { key: 'calcium', label: 'Calcium', value: s.avg.calcium, target: t.calcium, unit: 'mg' },
    { key: 'potassium', label: 'Potassium', value: s.avg.potassium, target: t.potassium, unit: 'mg' },
  ];
}
