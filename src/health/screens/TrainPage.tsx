import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Check, Lightbulb, Moon, Timer } from 'lucide-react';
import { Sheet } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { db } from '../data/db';
import { PLAN_RULES, type PlanItem } from '../data/plan';
import { pickDay, usePlanDays } from '../services/trainingPlan';
import { planDayFor, toLocalDate } from '../domain/dates';
import { lastSessionSummary, progressionHint, sessionsFor } from '../domain/training';
import type { SetLog } from '../domain/types';
import { deleteSet, logSet } from '../services/body';
import { Bar, PageHeader, Stepper } from '../components/bits';

export function TrainPage() {
  const today = toLocalDate();
  const [day, setDay] = useState(planDayFor(today));
  const { days: planDays, name: planName, custom } = usePlanDays();
  const plan = pickDay(planDays, day);
  const sets = useLiveQuery(() => db.sets.toArray(), []);
  const toast = useToast();
  const [open, setOpen] = useState<{ item: PlanItem; index: number } | null>(null);
  const isToday = day === planDayFor(today);
  const todaySets = (sets ?? []).filter((s) => s.date === today && s.planDay === day);
  const plannedSets = plan.items.reduce((n, i) => n + i.sets, 0);
  const doneSets = todaySets.length;

  return (
    <div className="space-y-3.5">
      <PageHeader title="Train" sub={`${isToday ? 'Today' : 'Viewing'} · Day ${day} of 7`} />
      <Link to="/health/training-plan" className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-sm">
        <span className="min-w-0 truncate">
          <span className="text-muted">{custom ? 'Your plan: ' : 'Sample plan · '}</span>
          <b>{planName}</b>
        </span>
        <span className="shrink-0 text-xs font-semibold text-accent">{custom ? 'Change' : 'Upload yours'}</span>
      </Link>
      <div className="flex gap-1" role="tablist" aria-label="Plan day">
        {planDays.map((d) => (
          <button key={d.day} role="tab" aria-selected={d.day === day} onClick={() => setDay(d.day)} className={`flex-1 rounded-2xl py-2 text-center ${d.day === day ? 'bg-ink text-white' : 'border border-border bg-surface text-muted'}`}>
            <span className="block text-[11px]">D{d.day}</span>
            <span className="block text-[10px] font-semibold">{d.short}</span>
          </button>
        ))}
      </div>

      <section className="rounded-[1.6rem] bg-ink p-[18px] text-white">
        <p className="text-xs text-[#B7C2BB]">{isToday ? 'Today' : `Day ${day}`}</p>
        <p className="display mt-0.5 text-[22px] font-semibold">{plan.title}</p>
        {plan.type === 'rest' ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-[#C9D2CC]">
            <Moon size={16} /> {plan.note}
          </p>
        ) : (
          <>
            {plannedSets > 0 && isToday ? (
              <>
                <Bar className="mt-2.5" value={(doneSets / plannedSets) * 100} color="var(--color-lime)" />
                <p className="mt-2 text-xs text-[#B7C2BB]">
                  {doneSets} of {plannedSets} sets · warm up 5–8 min first
                </p>
              </>
            ) : null}
            {plan.note ? <p className="mt-2 text-[13px] text-[#C9D2CC]">{plan.note}</p> : null}
            {plan.type === 'run' || plan.type === 'intervals' ? (
              <Link to={`/health/run?day=${day}`} className="mt-3.5 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-lime font-bold text-ink">
                <Timer size={18} /> Start {plan.type === 'intervals' ? 'interval' : 'run'} timer
              </Link>
            ) : null}
          </>
        )}
      </section>

      {plan.items.length > 0 ? (
        <section className="card p-4">
          <p className="text-[13px] font-semibold text-muted">Exercises</p>
          {plan.items.map((item) => {
            const done = todaySets.filter((s) => s.exerciseId === item.id);
            const hint = sets ? progressionHint(item, sets, today) : null;
            const last = sets ? lastSessionSummary(item, sets, today) : null;
            return (
              <div key={item.id} className="border-t border-border py-3 first-of-type:mt-2">
                <p className="text-[11px] font-semibold tracking-wide text-faint uppercase">{item.group}</p>
                <p className="mt-0.5 text-sm font-semibold">{item.name}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {item.sets} × {item.repsMin === item.repsMax ? item.repsMin : `${item.repsMin}–${item.repsMax}`} {item.unit === 'reps' ? '' : item.unit}
                  {item.note ? ` · ${item.note}` : ''}
                  {last ? ` · ${last}` : ''}
                </p>
                {hint ? (
                  <p className="mt-1.5 flex items-start gap-1.5 rounded-xl bg-accent-soft p-2 text-xs text-[#1B4D33]">
                    <Lightbulb size={14} className="mt-px shrink-0" /> {hint}
                  </p>
                ) : null}
                {isToday ? (
                  <div className="mt-2 flex gap-1.5">
                    {Array.from({ length: item.sets }, (_, i) => {
                      const s = done.find((d) => d.setIndex === i);
                      return (
                        <button key={i} onClick={() => setOpen({ item, index: i })} aria-label={`${item.name} set ${i + 1}${s ? ' done' : ''}`} className={`flex h-11 min-w-11 items-center justify-center rounded-xl px-2 text-xs font-semibold ${s ? 'bg-accent text-white' : 'border-2 border-border text-muted'}`}>
                          {s ? (s.weightKg ? `${s.weightKg}×${s.reps}` : <Check size={16} strokeWidth={3} />) : i + 1}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null}

      <section className="card space-y-1.5 p-4 text-xs text-muted">
        <p><b className="text-text">Progress:</b> {PLAN_RULES.strength}</p>
        <p><b className="text-text">Effort:</b> {PLAN_RULES.effort}</p>
        <p className="text-faint">{PLAN_RULES.safety}</p>
      </section>

      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open ? `${open.item.name} · set ${open.index + 1}` : ''}>
        {open && sets ? (
          <SetForm
            item={open.item}
            index={open.index}
            existing={todaySets.find((s) => s.exerciseId === open.item.id && s.setIndex === open.index)}
            previous={sessionsFor(open.item.id, sets).find((s) => s.date < today)?.sets[open.index] ?? todaySets.filter((s) => s.exerciseId === open.item.id).sort((a, b) => b.setIndex - a.setIndex)[0]}
            onSave={async (reps, weightKg) => {
              await logSet({ planDay: day, exerciseId: open.item.id, setIndex: open.index, reps, weightKg }, today);
              setOpen(null);
              toast('Set logged');
            }}
            onDelete={async (id) => {
              await deleteSet(id);
              setOpen(null);
            }}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

function SetForm({ item, existing, previous, onSave, onDelete }: { item: PlanItem; index: number; existing?: SetLog | undefined; previous?: SetLog | undefined; onSave: (reps: number, weight: number) => void; onDelete: (id: string) => void }) {
  const timed = item.unit === 'sec' || item.unit === 'min' || item.unit === 'm';
  const [reps, setReps] = useState(existing?.reps ?? previous?.reps ?? item.repsMax);
  const [weight, setWeight] = useState(existing?.weightKg ?? previous?.weightKg ?? 0);
  const unitWord = item.unit === 'sec' ? 'seconds' : item.unit === 'min' ? 'minutes' : item.unit === 'm' ? 'metres' : 'reps';
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        Target: {item.repsMin === item.repsMax ? item.repsMin : `${item.repsMin}–${item.repsMax}`} {unitWord}. Keep 2–3 reps in reserve.
      </p>
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold capitalize">{unitWord}</span>
        <Stepper label={unitWord} value={reps} onChange={setReps} step={timed && item.unit !== 'min' ? 5 : 1} min={0} max={timed ? 600 : 100} />
      </div>
      {!timed && item.kind === 'strength' ? (
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Weight (kg)</span>
          <Stepper label="weight in kg" value={weight} onChange={setWeight} step={2.5} min={0} max={300} />
        </div>
      ) : null}
      <div className="flex gap-2">
        {existing ? (
          <button onClick={() => onDelete(existing.id)} className="min-h-13 rounded-2xl border border-danger/30 px-4 text-sm font-semibold text-danger">
            Clear
          </button>
        ) : null}
        <button onClick={() => onSave(reps, timed ? 0 : weight)} className="min-h-13 flex-1 rounded-2xl bg-ink font-bold text-lime">
          Save set
        </button>
      </div>
    </div>
  );
}
