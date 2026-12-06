/**
 * Subinesh's "2027 — 6-Day Athletic Fitness Plan" (from his PDF).
 * Goal: maintain ~69–70 kg, useful strength, running ability, mobility and stamina.
 */
export type PlanItemKind = 'strength' | 'timed' | 'mobility';

export interface PlanItem {
  id: string;
  group: string; // muscle or activity group
  name: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  unit: 'reps' | 'sec' | 'min' | 'm' | 'reps each';
  kind: PlanItemKind;
  note?: string;
}

export interface PlanDay {
  day: number;
  title: string;
  short: string;
  type: 'strength' | 'run' | 'intervals' | 'circuit' | 'rest';
  note?: string;
  items: PlanItem[];
}

const s = (id: string, group: string, name: string, sets: number, repsMin: number, repsMax: number, unit: PlanItem['unit'] = 'reps', kind: PlanItemKind = 'strength', note?: string): PlanItem => ({
  id, group, name, sets, repsMin, repsMax, unit, kind, ...(note ? { note } : {}),
});

export const PLAN: PlanDay[] = [
  {
    day: 1, title: 'Upper-body strength + core', short: 'Upper', type: 'strength',
    note: 'Keep 2–3 good reps in reserve on most sets. Controlled form over maximum weight.',
    items: [
      s('d1-bench', 'Chest', 'Dumbbell or barbell bench press', 3, 6, 10),
      s('d1-pulldown', 'Back', 'Lat pulldown or assisted pull-up', 3, 8, 12),
      s('d1-incline', 'Chest', 'Incline dumbbell press', 2, 8, 12),
      s('d1-row', 'Back', 'Seated cable row', 3, 8, 12),
      s('d1-lateral', 'Shoulders', 'Dumbbell lateral raise', 2, 12, 15),
      s('d1-pushdown', 'Triceps', 'Rope pushdown', 2, 10, 15),
      s('d1-curl', 'Biceps', 'Dumbbell curl', 2, 10, 15),
      s('d1-plank', 'Core', 'Plank', 3, 30, 45, 'sec', 'timed'),
    ],
  },
  {
    day: 2, title: 'Easy run + mobility', short: 'Run', type: 'run',
    note: 'Comfortable pace — able to speak in short sentences.',
    items: [
      s('d2-run', 'Run', 'Easy jog or run-walk', 1, 20, 30, 'min', 'timed', 'Comfortable pace'),
      s('d2-calf', 'Mobility', 'Calf stretch', 2, 30, 30, 'sec', 'mobility', 'Each side'),
      s('d2-hip', 'Mobility', 'Hip-flexor stretch', 2, 30, 30, 'sec', 'mobility', 'Each side'),
      s('d2-ham', 'Mobility', 'Hamstring mobility', 2, 8, 8, 'reps', 'mobility', 'Gentle, no bouncing'),
      s('d2-ankle', 'Mobility', 'Ankle mobility', 2, 10, 10, 'reps each', 'mobility', 'Each side'),
    ],
  },
  {
    day: 3, title: 'Lower-body strength', short: 'Lower', type: 'strength',
    note: 'Strength days should feel challenging, not exhausting. Warm up 5–8 minutes.',
    items: [
      s('d3-squat', 'Quads', 'Goblet squat or barbell squat', 3, 6, 10),
      s('d3-rdl', 'Hamstrings', 'Romanian deadlift', 3, 8, 10),
      s('d3-legpress', 'Quads', 'Leg press or split squat', 2, 10, 12),
      s('d3-legcurl', 'Hamstrings', 'Lying leg curl', 2, 10, 12),
      s('d3-hipthrust', 'Glutes', 'Hip thrust or glute bridge', 2, 10, 12),
      s('d3-calf', 'Calves', 'Standing calf raise', 3, 12, 15),
      s('d3-deadbug', 'Core', 'Dead bug', 2, 8, 8, 'reps each'),
    ],
  },
  {
    day: 4, title: 'Upper-body volume + posture', short: 'Upper', type: 'strength',
    items: [
      s('d4-dbrow', 'Back', 'One-arm dumbbell row', 3, 10, 10, 'reps each'),
      s('d4-push', 'Chest', 'Push-ups or machine chest press', 3, 8, 12),
      s('d4-ngpulldown', 'Back', 'Neutral-grip pulldown', 2, 10, 12),
      s('d4-facepull', 'Shoulders', 'Face pulls', 2, 12, 15),
      s('d4-lateral', 'Shoulders', 'Lateral raise', 2, 12, 15),
      s('d4-hammer', 'Biceps', 'Hammer curl', 2, 10, 12),
      s('d4-overhead', 'Triceps', 'Overhead cable extension', 2, 10, 12),
    ],
  },
  {
    day: 5, title: 'Running intervals + core', short: 'Intervals', type: 'intervals',
    note: 'Progress gradually. New to intervals? Start with fewer rounds.',
    items: [
      s('d5-birddog', 'Core', 'Bird dog', 2, 8, 8, 'reps each', 'strength', 'Slow and controlled'),
      s('d5-sideplank', 'Core', 'Side plank', 2, 20, 30, 'sec', 'timed', 'Each side'),
    ],
  },
  {
    day: 6, title: 'Full-body athletic circuit + mobility', short: 'Circuit', type: 'circuit',
    items: [
      s('d6-squat', 'Legs', 'Bodyweight squat', 2, 12, 12),
      s('d6-inclinepush', 'Chest', 'Incline push-up', 2, 8, 12),
      s('d6-dbrow', 'Back', 'Dumbbell row', 2, 10, 10, 'reps each'),
      s('d6-stepup', 'Legs', 'Step-up', 2, 10, 10, 'reps each'),
      s('d6-carry', 'Grip', 'Farmer carry', 3, 30, 40, 'm', 'timed'),
      s('d6-bridge', 'Glutes', 'Glute bridge', 2, 12, 12),
      s('d6-mobility', 'Mobility', 'Full-body mobility', 1, 8, 10, 'min', 'mobility', 'Comfortable range only'),
    ],
  },
  { day: 7, title: 'Rest / relaxed walk', short: 'Rest', type: 'rest', note: 'A genuine recovery day. Reduce training if pain or unusual fatigue builds.', items: [] },
];

export function planDay(day: number): PlanDay {
  return PLAN.find((d) => d.day === day) ?? (PLAN[6] as PlanDay);
}

/** Day 5 interval session: warm-up, 4 × (1 min fast + 2 min recover), cool-down. */
export interface IntervalPhase { label: string; seconds: number; kind: 'warmup' | 'fast' | 'recover' | 'cooldown' | 'easy' }

export function intervalSession(rounds = 4, warmupMin = 8): IntervalPhase[] {
  const phases: IntervalPhase[] = [{ label: 'Warm-up walk + easy jog', seconds: warmupMin * 60, kind: 'warmup' }];
  for (let i = 1; i <= rounds; i++) {
    phases.push({ label: `Faster running · ${i} of ${rounds}`, seconds: 60, kind: 'fast' });
    phases.push({ label: `Recovery walk / jog · ${i} of ${rounds}`, seconds: 120, kind: 'recover' });
  }
  phases.push({ label: 'Cool-down walk', seconds: 300, kind: 'cooldown' });
  return phases;
}

/** Day 2 easy run. Plan rule: add no more than 5 minutes every 1–2 weeks if recovery is good. */
export function easyRunSession(minutes: number): IntervalPhase[] {
  return [{ label: 'Easy jog or run-walk', seconds: minutes * 60, kind: 'easy' }];
}

export const PLAN_RULES = {
  strength: 'When all reps feel controlled, add 1–2 reps or the smallest available weight increase.',
  running: 'Add no more than 5 minutes to the easy run every 1–2 weeks if recovery is good.',
  effort: 'Finish most strength sets with 2–3 reps still possible; stop if form breaks.',
  safety: 'General fitness template, not a medical prescription. Stop and seek medical help for chest pain, faintness or unusual breathlessness.',
};
