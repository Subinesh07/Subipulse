import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Moon, Plus, Trash2, Undo2 } from 'lucide-react';
import { Sheet, Skeleton } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { addDays, lastNDates, parseDate, planDayFor, toLocalDate } from '../domain/dates';
import { fmt, fmtAmount, pct, sumLogs } from '../domain/nutrition';
import { MEALS, MEAL_LABEL, MICROS, type FoodLog } from '../domain/types';
import { pickDay, usePlanDays } from '../services/trainingPlan';
import { addWater, setSleep, undoLastWater } from '../services/body';
import { deleteFoodLog, updateFoodLogQuantity } from '../services/food';
import { getPlan, logPlannedMeal, mealTotal, planDayForDate } from '../services/foodPlan';
import { Bar, MacroCard, NutrientList, Ring, Stepper } from '../components/bits';
import { useDay, useRange, useSettings } from '../components/useHealth';
import { CoachCard } from '../components/CoachCard';
import { coach } from '../domain/coach';
import { calcTargets, validDetails } from '../domain/targets';
import { allFoods } from '../services/food';
import { useShell } from './HealthShell';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function TodayPage() {
  const { date, setDate, openLog } = useShell();
  const settings = useSettings();
  const day = useDay(date);
  const toast = useToast();
  const [edit, setEdit] = useState<FoodLog | null>(null);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [microsOpen, setMicrosOpen] = useState(false);
  const foodPlan = useLiveQuery(getPlan, []);
  const { days: planDays } = usePlanDays();
  const recent = useRange(toLocalDate(), 28);
  const foods = useLiveQuery(allFoods, []);

  if (!settings || !day) return <TodaySkeleton />;
  const t = settings.targets;
  const total = sumLogs(day.logs);
  const left = Math.round(t.kcal - total.kcal);
  const today = toLocalDate();
  const week = lastNDates(addDays(today, 3), 7);
  const plan = pickDay(planDays, planDayFor(date));
  const glasses = Math.round(t.waterMl / 250);

  return (
    <div className="space-y-3.5">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-[13px] text-muted">{parseDate(date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}</p>
          <h1 className="display text-[26px] font-semibold">
            {date === today ? (settings.profile.name.trim() ? `${greeting()}, ${settings.profile.name.trim()}` : greeting()) : 'Looking back'}
          </h1>
        </div>
        <Link to="/" aria-label="All departments" className="flex h-11 w-11 items-center justify-center rounded-full bg-ink font-bold text-lime">
          {settings.profile.name.trim().slice(0, 1).toUpperCase() || '•'}
        </Link>
      </header>

      {!settings.profile.weightKg || !settings.profile.heightCm || !settings.profile.age ? (
        <Link to="/health/me" className="card flex items-center justify-between gap-3 border-2 border-lime p-4">
          <span>
            <span className="block text-sm font-bold">Set up your details</span>
            <span className="block text-xs text-muted">Enter your name, weight, height and age so your calorie and protein targets are calculated for you.</span>
          </span>
          <span className="shrink-0 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-lime">Set up</span>
        </Link>
      ) : null}

      <div className="flex gap-1" role="tablist" aria-label="Pick a day">
        {week.map((d) => {
          const active = d === date;
          const future = d > today;
          return (
            <button key={d} role="tab" aria-selected={active} disabled={future} onClick={() => setDate(d)} className={`flex-1 rounded-2xl py-2 text-center disabled:opacity-35 ${active ? 'bg-ink text-white' : 'text-muted'}`}>
              <span className="block text-[11px]">{parseDate(d).toLocaleDateString('en-IN', { weekday: 'narrow' })}</span>
              <span className="block text-[15px] font-bold">{parseDate(d).getDate()}</span>
            </button>
          );
        })}
      </div>

      <section className="flex items-center gap-4 rounded-[1.75rem] bg-ink p-[18px] text-white">
        <Ring value={pct(total.kcal, t.kcal)}>
          <p className="display text-[32px] leading-none font-bold">{fmt(Math.abs(left), 'kcal')}</p>
          <p className="mt-1 text-xs text-[#B7C2BB]">{left >= 0 ? 'kcal left' : 'kcal over'}</p>
        </Ring>
        <div className="flex flex-1 flex-col gap-3">
          <Stat label="Eaten" value={fmt(total.kcal, 'kcal')} />
          <Stat label="Goal" value={fmt(t.kcal, 'kcal')} />
          <Stat label="Fibre" value={`${fmt(total.fiber)} / ${t.fiber} g`} />
        </div>
      </section>

      <div className="flex gap-2">
        <MacroCard name="Protein" value={`${fmt(total.protein)} g`} target={`${t.proteinMin}–${t.proteinMax} g`} color="var(--color-protein)" pct={pct(total.protein, t.proteinMin)} />
        <MacroCard name="Carbs" value={`${fmt(total.carbs)} g`} target={`${t.carbs} g`} color="var(--color-carbs)" pct={pct(total.carbs, t.carbs)} />
        <MacroCard name="Fat" value={`${fmt(total.fat)} g`} target={`${t.fat} g`} color="var(--color-fat)" pct={pct(total.fat, t.fat)} />
      </div>

      {recent && foods ? (
        <CoachCard
          items={(() => {
            const pr = settings.profile;
            const details = { weightKg: pr.weightKg ?? undefined, heightCm: pr.heightCm ?? undefined, age: pr.age ?? undefined, sex: pr.sex, activity: pr.activity, goal: pr.goal };
            const planDayFood = foodPlan ? planDayForDate(foodPlan, planDayFor(date)) : undefined;
            return coach({
              date,
              hour: date === today ? new Date().getHours() : date < today ? 24 : 0,
              logs: day.logs,
              recentLogs: recent.logs,
              targets: t,
              foods,
              preferences: pr.preferences,
              goal: pr.goal,
              waterMl: day.waterMl,
              sleep: day.sleep,
              weights: recent.weights,
              plannedMeals: planDayFood?.meals.map((m) => ({ meal: m.meal, kcal: mealTotal(m).kcal })),
              trainingType: plan.type,
              formulaMaintenance: validDetails(details) ? calcTargets(details, t).tdee : undefined,
            });
          })()}
          date={date}
          foods={foods}
          onEditLog={(id) => setEdit(day.logs.find((l) => l.id === id) ?? null)}
          onLogPlanMeal={async (m) => {
            const pm = foodPlan ? planDayForDate(foodPlan, planDayFor(date))?.meals.find((x) => x.meal === m) : undefined;
            if (pm) {
              await logPlannedMeal(pm, date);
              toast('Logged as planned');
            }
          }}
        />
      ) : null}

      <Link to="/health/train" className="flex items-center gap-3 rounded-[1.4rem] bg-lime p-3.5 text-ink">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink text-lime">{plan.type === 'rest' ? <Moon size={20} /> : <span className="text-sm font-bold">D{plan.day}</span>}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold">Day {plan.day} of your plan</span>
          <span className="block truncate text-base font-bold">{plan.title}</span>
        </span>
        <span className="text-[13px] font-semibold">Open →</span>
      </Link>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-semibold text-muted">Water</p>
          <p className="text-[13px] font-semibold">
            {(day.waterMl / 1000).toFixed(2).replace(/0$/, '')} / {t.waterMl / 1000} L
          </p>
        </div>
        <div className="mt-2.5 flex gap-1" aria-hidden>
          {Array.from({ length: glasses }, (_, i) => (
            <span key={i} className="h-8 flex-1 rounded-[10px]" style={{ background: i < Math.floor(day.waterMl / 250) ? 'var(--color-water)' : 'var(--color-surface-2)' }} />
          ))}
        </div>
        <div className="mt-2.5 flex gap-1.5">
          <WaterBtn onClick={() => addWater(250, date)}>+ 250 ml</WaterBtn>
          <WaterBtn onClick={() => addWater(500, date)}>+ 500 ml</WaterBtn>
          <button aria-label="Undo last water" onClick={() => undoLastWater(date)} className="flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-2">
            <Undo2 size={18} />
          </button>
        </div>
      </section>

      <section className="card p-4">
        <p className="text-[13px] font-semibold text-muted">Meals</p>
        {MEALS.map((m) => {
          const items = day.logs.filter((l) => l.meal === m);
          const kcal = sumLogs(items).kcal;
          return (
            <div key={m} className="border-t border-border py-3 first-of-type:mt-2">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-semibold">
                  {MEAL_LABEL[m]} <span className="text-[13px] font-medium text-faint">{items.length ? `${fmt(kcal, 'kcal')} kcal` : ''}</span>
                </p>
                <button aria-label={`Add to ${MEAL_LABEL[m]}`} onClick={() => openLog(m)} className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-2">
                  <Plus size={18} />
                </button>
              </div>
              {(() => {
                const planned = foodPlan ? planDayForDate(foodPlan, planDayFor(date))?.meals.find((x) => x.meal === m) : undefined;
                if (!planned) return items.length === 0 ? <p className="mt-1 text-[13px] text-faint">Nothing yet — snap or search</p> : null;
                const pt = mealTotal(planned);
                if (items.length) return <p className="mt-0.5 text-[11px] text-faint">Plan: {fmt(pt.kcal, 'kcal')} kcal · {fmt(pt.protein)} g P</p>;
                return (
                  <div className="mt-1.5 flex items-center gap-2 rounded-2xl bg-surface-2 p-2.5">
                    <p className="min-w-0 flex-1 text-[13px]">
                      <span className="font-semibold">Planned:</span> {planned.items.map((i) => i.amount || i.name).join(', ')}
                      <span className="block text-xs text-muted">
                        {fmt(pt.kcal, 'kcal')} kcal · {fmt(pt.protein)} g protein
                      </span>
                    </p>
                    <button
                      onClick={async () => {
                        await logPlannedMeal(planned, date);
                        toast(`${MEAL_LABEL[m]} logged as planned`);
                      }}
                      className="shrink-0 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-lime"
                    >
                      Log as planned
                    </button>
                  </div>
                );
              })()}
              {items.map((l) => (
                <button key={l.id} onClick={() => setEdit(l)} className="flex w-full items-center justify-between py-1.5 text-left text-sm">
                  <span className="min-w-0 truncate pr-2">
                    {l.name}
                    {l.quantity !== 1 ? <span className="text-muted"> × {l.quantity}</span> : null}
                  </span>
                  <span className="shrink-0 text-right text-muted">
                    {fmt(l.nutrients.kcal, 'kcal')} <span className="text-faint">· {fmt(l.nutrients.protein)}g P</span>
                  </span>
                </button>
              ))}
            </div>
          );
        })}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setSleepOpen(true)} className="card p-4 text-left">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-muted">
            <Moon size={15} /> Sleep
          </p>
          <p className="mt-1.5 text-xl font-bold">{day.sleep ? `${Math.floor(day.sleep.hours)} h ${Math.round((day.sleep.hours % 1) * 60)} m` : 'Log it'}</p>
          <p className="text-xs" style={{ color: day.sleep && day.sleep.hours < t.sleepMin ? 'var(--color-carbs)' : 'var(--color-muted)' }}>
            Target {t.sleepMin}–{t.sleepMax} h
          </p>
        </button>
        <div className="card p-4">
          <p className="text-[13px] font-semibold text-muted">Sodium</p>
          <p className="mt-1.5 text-xl font-bold">{fmt(total.sodium, 'mg')} mg</p>
          <p className="text-xs" style={{ color: total.sodium > t.sodiumMax ? 'var(--color-carbs)' : 'var(--color-muted)' }}>
            Limit {t.sodiumMax.toLocaleString('en-IN')} mg
          </p>
        </div>
      </div>

      <button onClick={() => setMicrosOpen(true)} className="card block w-full p-4 text-left" aria-label="All nutrients today">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-semibold text-muted">Vitamins & minerals today</p>
          <span className="text-xs font-semibold text-accent">See all {MICROS.length}</span>
        </div>
        {day.logs.length === 0 ? (
          <p className="mt-2 text-sm text-faint">Log food to see vitamins and minerals.</p>
        ) : (
          <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2">
            {MICROS.filter((m) => !m.limit)
              .map((m) => ({ m, p: pct(total[m.key] ?? 0, t[m.target]) }))
              .sort((a, b) => a.p - b.p)
              .slice(0, 4)
              .map(({ m, p }) => (
                <div key={m.key}>
                  <div className="flex justify-between text-xs">
                    <span>{m.label}</span>
                    <span className="text-muted">{p}%</span>
                  </div>
                  <Bar className="mt-1 h-1.5" value={p} color={p >= 80 ? 'var(--color-accent)' : 'var(--color-carbs)'} />
                </div>
              ))}
          </div>
        )}
      </button>

      <Sheet open={microsOpen} onClose={() => setMicrosOpen(false)} title="Vitamins & minerals">
        <NutrientList total={total} targets={t} />
        {day.logs.some((l) => l.source === 'quick') ? <p className="mt-3 text-xs text-faint">Quick-calorie entries have no vitamin or mineral data — log by search or photo to count them.</p> : null}
        <p className="mt-3 text-xs text-faint">
          Daily targets: ICMR-NIN 2020 for Indian adults. Vitamin D comes mostly from 15–20 min of midday sun; food alone rarely reaches {fmtAmount(t.vitD)} µg.
        </p>
      </Sheet>

      <Sheet open={edit !== null} onClose={() => setEdit(null)} title="Edit entry">
        {edit ? (
          <EditEntry
            log={edit}
            onSave={async (q) => {
              await updateFoodLogQuantity(edit.id, q);
              setEdit(null);
            }}
            onDelete={async () => {
              await deleteFoodLog(edit.id);
              toast('Removed');
              setEdit(null);
            }}
          />
        ) : null}
      </Sheet>
      <Sheet open={sleepOpen} onClose={() => setSleepOpen(false)} title="Last night's sleep">
        <SleepForm
          initial={day.sleep?.hours ?? 7}
          onSave={async (h) => {
            await setSleep(h, date);
            setSleepOpen(false);
          }}
        />
      </Sheet>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-[#B7C2BB]">{label}</p>
      <p className="mt-0.5 text-lg font-bold">{value}</p>
    </div>
  );
}

function WaterBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="min-h-11 flex-1 rounded-2xl bg-surface-2 text-[13px] font-semibold">
      {children}
    </button>
  );
}

function EditEntry({ log, onSave, onDelete }: { log: FoodLog; onSave: (q: number) => void; onDelete: () => void }) {
  const [q, setQ] = useState(log.quantity);
  const per = log.nutrients.kcal / log.quantity;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-surface p-4">
        <p className="font-semibold">{log.name}</p>
        <p className="mt-1 text-sm text-muted">
          {log.unitLabel} · {fmt(per * q, 'kcal')} kcal · {fmt((log.nutrients.protein / log.quantity) * q)} g protein
        </p>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted">Quantity</span>
        <Stepper label="quantity" value={q} onChange={setQ} step={0.5} min={0.5} max={20} />
      </div>
      <div className="flex gap-2">
        <button onClick={onDelete} aria-label="Delete entry" className="flex h-13 w-13 items-center justify-center rounded-2xl border border-danger/30 text-danger">
          <Trash2 size={20} />
        </button>
        <button onClick={() => onSave(q)} className="min-h-13 flex-1 rounded-2xl bg-ink font-bold text-lime">
          Save
        </button>
      </div>
    </div>
  );
}

function SleepForm({ initial, onSave }: { initial: number; onSave: (h: number) => void }) {
  const [h, setH] = useState(initial);
  return (
    <div className="space-y-5">
      <div className="flex justify-center">
        <Stepper label="hours of sleep" value={h} onChange={setH} step={0.25} min={0} max={14} format={(v) => `${Math.floor(v)} h ${Math.round((v % 1) * 60)} m`} />
      </div>
      <button onClick={() => onSave(h)} className="min-h-13 w-full rounded-2xl bg-ink font-bold text-lime">
        Save sleep
      </button>
    </div>
  );
}

function TodaySkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-44 w-full rounded-[1.75rem]" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
