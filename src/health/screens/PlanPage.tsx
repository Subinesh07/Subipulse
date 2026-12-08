import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { FileUp, Sparkles, Trash2, X } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { fmt, pct } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/types';
import { allFoods } from '../services/food';
import { dayTotal, getPlan, mealTotal, parseTypedPlan, pdfToBase64, readPlanWithGemini, removePlan, savePlan, type FoodPlan } from '../services/foodPlan';
import { fileToBase64, VisionError } from '../services/vision';
import { Bar, NutrientList, PageHeader, Pill } from '../components/bits';
import { useSettings } from '../components/useHealth';

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function PlanPage() {
  const settings = useSettings();
  const saved = useLiveQuery(getPlan, []);
  const [draft, setDraft] = useState<FoodPlan | null>(null);
  const [importing, setImporting] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  if (!settings || saved === undefined) return <div className="p-6 text-sm text-muted">Loading…</div>;

  const showImport = importing || (!saved && !draft);
  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md space-y-3 px-4 pt-4 pb-28">
      <PageHeader title="Food plan" sub={draft ? 'Check it, then save' : saved ? saved.name : 'Upload your diet chart'} back="/health/me" />
      {draft ? (
        <>
          <PlanView plan={draft} onChange={(p) => setDraft(p.days.length ? p : null)} targets={settings.targets} />
          <div className="pb-safe fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-md gap-2 border-t border-border bg-surface px-4 pt-3 pb-5">
            <button onClick={() => setDraft(null)} className="min-h-13 flex-1 rounded-2xl bg-surface-2 font-semibold">
              Discard
            </button>
            <button
              onClick={async () => {
                await savePlan(draft);
                setDraft(null);
                setImporting(false);
                toast('Plan saved — it shows on Today');
                navigate('/health');
              }}
              className="min-h-13 flex-[2] rounded-2xl bg-ink font-bold text-lime"
            >
              Save plan
            </button>
          </div>
        </>
      ) : showImport ? (
        <ImportPlan hasKey={!!settings.ai.geminiKey} apiKey={settings.ai.geminiKey} model={settings.ai.geminiModel} onRead={setDraft} onCancel={saved ? () => setImporting(false) : undefined} />
      ) : saved ? (
        <>
          <PlanView plan={saved} onChange={(p) => void (p.days.length ? savePlan(p) : removePlan())} targets={settings.targets} />
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setImporting(true)} className="min-h-12 rounded-2xl bg-surface-2 text-sm font-semibold">
              Replace plan
            </button>
            <button
              onClick={async () => {
                if (!window.confirm('Remove this food plan? Food you already logged stays.')) return;
                await removePlan();
                toast('Plan removed');
              }}
              className="min-h-12 rounded-2xl bg-surface-2 text-sm font-semibold text-danger"
            >
              Remove plan
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ImportPlan({ hasKey, apiKey, model, onRead, onCancel }: { hasKey: boolean; apiKey: string; model: string; onRead: (p: FoodPlan) => void; onCancel?: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notFound, setNotFound] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  async function run(fn: (signal: AbortSignal) => Promise<FoodPlan>) {
    setBusy(true);
    setError(undefined);
    setNotFound([]);
    abortRef.current = new AbortController();
    try {
      onRead(await fn(abortRef.current.signal));
    } catch (e) {
      setError(e instanceof VisionError ? e.message : 'Could not read the plan. Try again, or paste it as text.');
    } finally {
      setBusy(false);
    }
  }

  async function readTyped() {
    const r = parseTypedPlan(text, await allFoods());
    setNotFound(r.notFound);
    if (r.plan) onRead(r.plan);
    else setError('No foods recognised. Use lines like “Breakfast: 3 idli, sambar”.');
  }

  return (
    <div className="space-y-3">
      <section className="card space-y-3 p-4">
        <p className="text-sm font-semibold">Upload your diet chart</p>
        <p className="text-xs text-muted">PDF, screenshot or a photo of a printed plan. Gemini reads it; every food is then calculated with the app's food list where possible.</p>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,image/*"
          className="hidden"
          aria-label="Plan file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            void run(async (signal) => {
              const file = f.type === 'application/pdf' ? await pdfToBase64(f) : await fileToBase64(f, 1600, 0.85);
              return readPlanWithGemini({ file: { base64: file.base64, mimeType: file.mimeType } }, apiKey, model, { signal });
            });
          }}
        />
        <button disabled={!hasKey || busy} onClick={() => fileRef.current?.click()} className="flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-ink font-bold text-lime disabled:opacity-40">
          <FileUp size={18} /> Choose PDF or photo
        </button>
        {!hasKey ? <p className="text-xs text-muted">Needs your free Gemini key (Me → Photo AI). Without it, type the plan below.</p> : null}
      </section>

      <section className="card space-y-2.5 p-4">
        <p className="text-sm font-semibold">Or paste / type it</p>
        <textarea
          aria-label="Plan text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder={'Breakfast: 3 idli, sambar, 2 boiled eggs\nLunch: 1 cup rice, dal, poriyal, 150 g curd\nSnack: banana, 30 g peanuts\nDinner: 3 chapati, paneer butter masala'}
          className="w-full rounded-2xl border border-border bg-surface-2 p-3 text-sm"
        />
        <p className="text-[11px] text-faint">Different menus per day? Start each with a day line, e.g. “Monday:” or “Mon/Thu:”.</p>
        <div className="flex gap-2">
          {hasKey ? (
            <button disabled={busy || !text.trim()} onClick={() => void run((signal) => readPlanWithGemini({ text }, apiKey, model, { signal }))} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-ink text-sm font-bold text-lime disabled:opacity-40">
              <Sparkles size={16} /> Read with Gemini
            </button>
          ) : null}
          <button disabled={busy || !text.trim()} onClick={() => void readTyped()} className="min-h-12 flex-1 rounded-2xl bg-surface-2 text-sm font-semibold disabled:opacity-40">
            Read {hasKey ? 'offline' : 'plan'}
          </button>
        </div>
      </section>

      {busy ? (
        <div role="status" className="card flex items-center justify-between p-4 text-sm">
          <span>Reading your plan… (up to a minute for long PDFs)</span>
          <button onClick={() => abortRef.current?.abort()} className="font-semibold text-accent">
            Cancel
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-2xl bg-[#FDECEA] p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {notFound.length ? <p className="rounded-2xl bg-[#FFF4E0] p-3 text-xs text-[#6A4300]">Not in the food list, skipped: {notFound.join(', ')}. Add them in Search → Create your own food, or use Gemini.</p> : null}
      {onCancel ? (
        <button onClick={onCancel} className="w-full py-2 text-sm font-semibold text-muted">
          Keep current plan
        </button>
      ) : null}
    </div>
  );
}

function PlanView({ plan, onChange, targets }: { plan: FoodPlan; onChange: (p: FoodPlan) => void; targets: NonNullable<ReturnType<typeof useSettings>>['targets'] }) {
  const [di, setDi] = useState(0);
  const day = plan.days[Math.min(di, plan.days.length - 1)]!;
  const total = dayTotal(day);
  const removeItem = (mi: number, ii: number) => {
    const days = plan.days.map((d, x) =>
      x !== di ? d : { ...d, meals: d.meals.map((m, y) => (y !== mi ? m : { ...m, items: m.items.filter((_, z) => z !== ii) })).filter((m) => m.items.length) },
    );
    onChange({ ...plan, days: days.filter((d) => d.meals.length) });
  };
  return (
    <>
      {plan.days.length > 1 ? (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
          {plan.days.map((d, i) => (
            <Pill key={i} active={i === di} onClick={() => setDi(i)}>
              {d.label}
            </Pill>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-muted">{day.weekdays.length ? `For ${day.weekdays.map((w) => WD[w - 1]).join(', ')}` : 'Every day'}</p>

      <section className="card p-4">
        <p className="text-[13px] font-semibold text-muted">This plan gives you</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Stat label="Calories" v={`${fmt(total.kcal, 'kcal')}`} target={`/ ${targets.kcal.toLocaleString('en-IN')} kcal`} p={pct(total.kcal, targets.kcal)} />
          <Stat label="Protein" v={`${fmt(total.protein)} g`} target={`/ ${targets.proteinMin}–${targets.proteinMax} g`} p={pct(total.protein, targets.proteinMin)} />
        </div>
        <p className="mt-2 text-xs text-muted">
          Carbs {fmt(total.carbs)} g · Fat {fmt(total.fat)} g · Fibre {fmt(total.fiber)} g
        </p>
        {total.protein < targets.proteinMin * 0.9 ? <p className="mt-2 rounded-xl bg-[#FFF4E0] p-2.5 text-xs text-[#6A4300]">This plan is {Math.round(targets.proteinMin - total.protein)} g short of your protein target.</p> : null}
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-semibold text-accent">Vitamins & minerals in this plan</summary>
          <div className="mt-2.5">
            <NutrientList total={total} targets={targets} />
          </div>
        </details>
      </section>

      {day.meals.map((m, mi) => (
        <section key={m.meal} className="card p-4">
          <div className="flex items-baseline justify-between">
            <p className="font-bold">
              {MEAL_LABEL[m.meal]}
              {m.time ? <span className="ml-1.5 text-xs font-medium text-muted">{m.time}</span> : null}
            </p>
            <p className="text-xs text-muted">
              {fmt(mealTotal(m).kcal, 'kcal')} kcal · {fmt(mealTotal(m).protein)} g P
            </p>
          </div>
          <ul className="mt-2 divide-y divide-border">
            {m.items.map((it, ii) => (
              <li key={ii} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{it.name}</p>
                  <p className="text-xs text-muted">
                    {it.amount ? `${it.amount} · ` : ''}
                    {Math.round(it.grams)} g · {fmt(it.nutrients.kcal, 'kcal')} kcal · P {fmt(it.nutrients.protein)} g
                  </p>
                  <p className="text-[11px] text-faint">{it.basis === 'food-list' ? `Calculated from ${it.foodName}` : 'Gemini estimate (checked)'}</p>
                </div>
                <button aria-label={`Remove ${it.name}`} onClick={() => removeItem(mi, ii)} className="flex h-9 w-9 items-center justify-center rounded-xl text-muted">
                  {plan.days.length === 1 && day.meals.length === 1 && m.items.length === 1 ? <Trash2 size={15} /> : <X size={15} />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {plan.notes ? <p className="card p-4 text-xs text-muted">Notes: {plan.notes}</p> : null}
    </>
  );
}

function Stat({ label, v, target, p }: { label: string; v: string; target: string; p: number }) {
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <p className="text-lg font-bold">
        {v} <span className="text-xs font-medium text-muted">{target}</span>
      </p>
      <Bar className="mt-1 h-1.5" value={p} />
    </div>
  );
}
