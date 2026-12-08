import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Camera, ChevronRight, Scale } from 'lucide-react';
import { Sheet, Skeleton } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { db } from '../data/db';
import { usePlanDays } from '../services/trainingPlan';
import { PLAN } from '../data/plan';
import { lastNDates, parseDate, planDayFor, toLocalDate } from '../domain/dates';
import { fmt, sumLogs } from '../domain/nutrition';
import { personalRecords } from '../domain/training';
import { addWeight } from '../services/body';
import { MiniBars, PageHeader, Pill, Stepper, Tile } from '../components/bits';
import { useRange, useSettings } from '../components/useHealth';

const RANGES = [7, 30, 90] as const;

export function ProgressPage() {
  const today = toLocalDate();
  const [range, setRange] = useState<(typeof RANGES)[number]>(7);
  const data = useRange(today, range);
  const { days: planDays } = usePlanDays();
  const settings = useSettings();
  const photoCount = useLiveQuery(() => db.photos.count(), []);
  const toast = useToast();
  const [weighOpen, setWeighOpen] = useState(false);

  if (!data || !settings) return <Skeleton className="h-64 w-full" />;
  const t = settings.targets;
  const days = lastNDates(today, range);
  const label = (d: string) => (range === 7 ? parseDate(d).toLocaleDateString('en-IN', { weekday: 'narrow' }) : '');
  const perDay = days.map((d) => sumLogs(data.logs.filter((l) => l.date === d)));
  const logged = perDay.filter((n) => n.kcal > 0);
  const avgKcal = logged.length ? Math.round(logged.reduce((s, n) => s + n.kcal, 0) / logged.length) : 0;
  const proteinDays = logged.filter((n) => n.protein >= t.proteinMin).length;
  const trainDays = new Set([...data.sets.filter((s) => days.includes(s.date)).map((s) => s.date), ...data.runs.map((r) => r.date)]);
  const plannedTrain = days.filter((d) => planDayFor(d) !== 7).length;
  const weights = data.weights.filter((w) => days.includes(w.date) || range === 90);
  const lastWeight = data.weights.at(-1);
  const sleepVals = days.map((d) => data.sleep.find((s) => s.date === d)?.hours ?? 0);
  const sleepLogged = sleepVals.filter((h) => h > 0);
  const avgSleep = sleepLogged.length ? sleepLogged.reduce((a, b) => a + b, 0) / sleepLogged.length : null;
  const prs = personalRecords(data.sets, [...planDays.flatMap((d) => d.items), ...PLAN.flatMap((d) => d.items)].filter((it, i, a) => a.findIndex((x) => x.id === it.id) === i));
  const hasGoal = t.weightMax > 0;
  const wMin = Math.min(...(hasGoal ? [t.weightMin - 1] : []), ...weights.map((w) => w.kg - 1));
  const wMax = Math.max(...(hasGoal ? [t.weightMax + 1] : []), ...weights.map((w) => w.kg + 1));
  const goalText = t.weightMin === t.weightMax ? `${t.weightMax} kg` : `${t.weightMin}–${t.weightMax} kg`;
  // A single goal weight counts as reached within ±0.5 kg.
  const inGoal = (kg: number) => kg >= t.weightMin - (t.weightMin === t.weightMax ? 0.5 : 0) && kg <= t.weightMax + (t.weightMin === t.weightMax ? 0.5 : 0);

  return (
    <div className="space-y-3">
      <PageHeader title="Progress" sub={`Last ${range} days`} />
      <div className="flex gap-1.5">
        {RANGES.map((r) => (
          <Pill key={r} active={range === r} onClick={() => setRange(r)}>
            {r === 7 ? 'Week' : r === 30 ? 'Month' : '3 months'}
          </Pill>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Tile value={`${trainDays.size}/${plannedTrain}`} label="training days" />
        <Tile value={`${proteinDays}/${logged.length || 0}`} label="protein days" />
        <Tile value={avgKcal ? fmt(avgKcal, 'kcal') : '—'} label="avg kcal" />
      </div>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-semibold text-muted">Weight</p>
          <button onClick={() => setWeighOpen(true)} className="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold">
            <Scale size={14} /> Log weight
          </button>
        </div>
        {lastWeight ? (
          <p className="mt-1 text-sm font-bold">
            {lastWeight.kg} kg ·{' '}
            {t.weightMax > 0 ? (
              <span className={inGoal(lastWeight.kg) ? 'text-accent' : 'text-carbs'}>{inGoal(lastWeight.kg) ? `at your ${goalText} goal` : `goal ${goalText}`}</span>
            ) : (
              <span className="font-medium text-faint">set a goal weight in Me</span>
            )}
          </p>
        ) : (
          <p className="mt-1 text-sm text-faint">No weigh-ins yet. Weigh in the morning, same time each week.</p>
        )}
        {weights.length > 1 ? (
          <div className="mt-3 flex h-24 items-end gap-1.5" aria-label="Weight trend">
            {weights.slice(-14).map((w) => (
              <div key={w.id} className="flex-1 rounded-lg bg-[#C9D2C3] last:bg-ink" style={{ height: `${10 + ((w.kg - wMin) / (wMax - wMin || 1)) * 85}%` }} title={`${w.date}: ${w.kg} kg`} />
            ))}
          </div>
        ) : null}
      </section>

      <section className="card p-4">
        <div className="flex justify-between">
          <p className="text-[13px] font-semibold text-muted">Protein</p>
          <p className="text-xs text-muted">target {t.proteinMin}–{t.proteinMax} g</p>
        </div>
        <div className="mt-3">
          <MiniBars data={perDay.slice(-14).map((n, i) => ({ label: label(days.slice(-14)[i]!), value: n.protein }))} max={t.proteinMax + 10} color="#AFC6EE" goodColor="var(--color-protein)" threshold={t.proteinMin} />
        </div>
      </section>

      <section className="card p-4">
        <div className="flex justify-between">
          <p className="text-[13px] font-semibold text-muted">Sleep</p>
          <p className="text-xs text-muted">
            {avgSleep !== null ? `avg ${Math.floor(avgSleep)} h ${Math.round((avgSleep % 1) * 60)} m · ` : ''}target {t.sleepMin}–{t.sleepMax} h
          </p>
        </div>
        <div className="mt-3">
          <MiniBars data={sleepVals.slice(-14).map((h, i) => ({ label: label(days.slice(-14)[i]!), value: h }))} max={10} color="#C9C2EE" goodColor="var(--color-sleep)" threshold={t.sleepMin} height={60} />
        </div>
      </section>

      <Link to="/health/photos" className="card flex items-center gap-3 p-4">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink text-lime">
          <Camera size={20} />
        </span>
        <span className="flex-1">
          <span className="block text-[15px] font-semibold">Body progress photos</span>
          <span className="block text-xs text-muted">{photoCount ? `${photoCount} photo${photoCount === 1 ? '' : 's'} · compare dates` : 'Front, side & back poses · private to this phone'}</span>
        </span>
        <ChevronRight size={18} className="text-faint" />
      </Link>

      <section className="card p-4">
        <p className="text-[13px] font-semibold text-muted">Personal records</p>
        {prs.length === 0 ? <p className="mt-2 text-sm text-faint">Log sets with weight on the Train tab to see records.</p> : null}
        {prs.slice(0, 8).map((p) => (
          <div key={p.item.id} className="flex justify-between border-t border-border py-2.5 text-sm first-of-type:mt-2">
            <span className="min-w-0 truncate pr-2">{p.item.name}</span>
            <span className="shrink-0 font-bold">
              {p.weightKg} kg × {p.reps}
            </span>
          </div>
        ))}
      </section>

      <Link to="/health/insights" className="flex min-h-13 items-center justify-center rounded-2xl bg-ink font-bold text-lime">
        See weekly insights →
      </Link>

      <Sheet open={weighOpen} onClose={() => setWeighOpen(false)} title="Log weight">
        <WeighForm
          initial={lastWeight?.kg ?? 70}
          onSave={async (kg) => {
            await addWeight(kg);
            setWeighOpen(false);
            toast('Weight saved');
          }}
        />
      </Sheet>
    </div>
  );
}

function WeighForm({ initial, onSave }: { initial: number; onSave: (kg: number) => void }) {
  const [kg, setKg] = useState(initial);
  return (
    <div className="space-y-5">
      <div className="flex justify-center">
        <Stepper label="weight in kg" value={kg} onChange={setKg} step={0.1} min={30} max={200} format={(v) => `${v.toFixed(1)} kg`} />
      </div>
      <button onClick={() => onSave(kg)} className="min-h-13 w-full rounded-2xl bg-ink font-bold text-lime">
        Save
      </button>
    </div>
  );
}
