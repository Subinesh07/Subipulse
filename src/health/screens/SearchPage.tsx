import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search as SearchIcon, Sparkles } from 'lucide-react';
import { Field, Sheet, inputClass } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import type { FoodItem } from '../data/foodTypes';
import { toLocalDate } from '../domain/dates';
import { fmt } from '../domain/nutrition';
import { searchFoods } from '../domain/search';
import { MEALS, MEAL_LABEL, ZERO, type Meal } from '../domain/types';
import { allFoods, logFromFood, saveCustomFood } from '../services/food';
import { PageHeader, Pill, Stepper } from '../components/bits';
import { useSettings } from '../components/useHealth';
import { searchFoodsAI } from '../services/aiFoods';
import { VisionError } from '../services/vision';

const CATS: { id: FoodItem['category'] | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'indian', label: 'Indian' },
  { id: 'basic', label: 'Basics' },
  { id: 'packaged', label: 'Packaged' },
  { id: 'mine', label: 'My foods' },
];

export function SearchPage() {
  const [params] = useSearchParams();
  const meal = (MEALS.includes(params.get('meal') as Meal) ? params.get('meal') : 'lunch') as Meal;
  const date = params.get('date') ?? toLocalDate();
  const navigate = useNavigate();
  const toast = useToast();
  const foods = useLiveQuery(allFoods, []);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<FoodItem['category'] | 'all'>('all');
  const [sel, setSel] = useState<FoodItem | null>(null);
  const [servings, setServings] = useState(1);
  const [creating, setCreating] = useState(false);
  const results = useMemo(() => (foods ? searchFoods(foods, q, cat) : []), [foods, q, cat]);
  const settings = useSettings();
  const hasKey = Boolean(settings?.ai.geminiKey);
  const [ai, setAi] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; foods: FoodItem[]; msg?: string; for?: string }>({ state: 'idle', foods: [] });
  const aiAbort = useRef<AbortController | null>(null);

  // Ask Gemini once the user stops typing (3+ letters). Local matches show instantly; AI results add below.
  useEffect(() => {
    const term = q.trim();
    aiAbort.current?.abort();
    if (!settings || !hasKey || term.length < 3 || cat === 'mine') {
      setAi({ state: 'idle', foods: [] });
      return;
    }
    const timer = window.setTimeout(async () => {
      const ctrl = new AbortController();
      aiAbort.current = ctrl;
      setAi({ state: 'loading', foods: [], for: term });
      try {
        const list = await searchFoodsAI(term, settings.ai.geminiKey, settings.ai.geminiModel, { signal: ctrl.signal });
        if (!ctrl.signal.aborted) setAi({ state: 'done', foods: list, for: term });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setAi({ state: 'error', foods: [], for: term, msg: e instanceof VisionError ? e.message : 'AI search failed.' });
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [q, cat, hasKey, settings?.ai.geminiKey, settings?.ai.geminiModel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => aiAbort.current?.abort(), []);
  const localIds = new Set(results.map((r) => r.name.toLowerCase()));
  const aiFoods = ai.foods.filter((f) => !localIds.has(f.name.toLowerCase()));

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md px-4 pt-4 pb-56">
      <PageHeader title="Search food" sub={MEAL_LABEL[meal]} back="/health" />
      <label className="mb-2.5 flex min-h-13 items-center gap-2.5 rounded-2xl border border-border bg-surface px-3.5">
        <SearchIcon size={20} className="text-muted" />
        <span className="sr-only">Search foods</span>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Dosa, egg, biryani, paneer…" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
      </label>
      <div className="mb-3.5 flex gap-1.5 overflow-x-auto">
        {CATS.map((c) => (
          <Pill key={c.id} active={cat === c.id} onClick={() => setCat(c.id)}>
            {c.label}
          </Pill>
        ))}
      </div>
      {foods === undefined ? <div className="skeleton h-20 w-full" /> : null}
      {foods && results.length === 0 && aiFoods.length === 0 && ai.state !== 'loading' ? (
        <div className="card p-5 text-center">
          <p className="font-semibold">No match for “{q}”</p>
          <p className="mt-1 text-sm text-muted">{hasKey ? 'Gemini found nothing either. Add it once as your own food.' : 'Add it once as your own food — or turn on AI search in Me → Photo AI.'}</p>
          <button onClick={() => setCreating(true)} className="mt-3 min-h-11 rounded-2xl bg-ink px-4 text-sm font-bold text-lime">
            Create “{q || 'new food'}”
          </button>
        </div>
      ) : null}
      <div className="space-y-1.5">
        {results.map((f) => (
          <button
            key={f.id}
            onClick={() => {
              setSel(f);
              setServings(1);
            }}
            className={`flex w-full items-center gap-3 rounded-[1.1rem] bg-surface p-3 text-left ${sel?.id === f.id ? 'border-2 border-ink' : 'border border-border'}`}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">{f.name}</span>
              <span className="block text-xs text-muted">{f.serving.label}</span>
              <span className="mt-0.5 block text-xs text-faint">
                ~{fmt(f.per.kcal, 'kcal')} kcal · P {fmt(f.per.protein)} · C {fmt(f.per.carbs)} · F {fmt(f.per.fat)}
              </span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2">
              <Plus size={18} />
            </span>
          </button>
        ))}
      </div>
      {q.trim().length >= 3 && cat !== 'mine' ? (
        <section className="mt-4" aria-label="Results from Gemini">
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-muted">
            <Sparkles size={15} className="text-carbs" /> More from Gemini
            {ai.state === 'loading' ? <span className="font-normal text-faint">· searching…</span> : null}
          </p>
          {!hasKey ? (
            <button onClick={() => navigate('/health/me')} className="card w-full p-3 text-left text-sm text-muted">
              Search any food — Lay's, Kurkure, any mittai — by adding your free Gemini key in <b className="text-text">Me → Photo AI</b>.
            </button>
          ) : null}
          {ai.state === 'loading' ? (
            <div className="space-y-1.5" aria-busy="true">
              {[0, 1, 2].map((i) => <div key={i} className="skeleton h-[72px] w-full rounded-[1.1rem]" />)}
            </div>
          ) : null}
          {ai.state === 'error' ? <p role="alert" className="rounded-2xl bg-[#FFF4E0] p-3 text-sm text-[#6A4300]">{ai.msg}</p> : null}
          {ai.state === 'done' && aiFoods.length === 0 && results.length > 0 ? <p className="text-sm text-faint">Nothing extra from Gemini.</p> : null}
          <div className="space-y-1.5">
            {aiFoods.map((f) => (
              <button
                key={f.id}
                onClick={() => {
                  setSel(f);
                  setServings(1);
                }}
                className={`flex w-full items-center gap-3 rounded-[1.1rem] bg-surface p-3 text-left ${sel?.id === f.id ? 'border-2 border-ink' : 'border border-border'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{f.name}</span>
                  <span className="block text-xs text-muted">{f.serving.label}</span>
                  <span className="mt-0.5 block text-xs text-faint">
                    ~{fmt(f.per.kcal, 'kcal')} kcal · P {fmt(f.per.protein)} · C {fmt(f.per.carbs)} · F {fmt(f.per.fat)}
                  </span>
                </span>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2">
                  <Plus size={18} />
                </span>
              </button>
            ))}
          </div>
          {aiFoods.length ? <p className="mt-2 text-xs text-faint">AI estimates — for packets, the label is most accurate. Foods you add are saved to My foods and work offline next time.</p> : null}
        </section>
      ) : null}
      {foods && (results.length > 0 || aiFoods.length > 0) ? (
        <button onClick={() => setCreating(true)} className="mt-3 w-full py-2 text-sm font-semibold text-accent">
          + Create your own food (e.g. your protein-ball recipe)
        </button>
      ) : null}

      {sel ? (
        <section className="pb-safe fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md rounded-t-[1.75rem] border-t border-border bg-surface px-4 pt-4 pb-6 shadow-[0_-8px_24px_rgba(20,26,22,0.08)]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-base font-bold">{sel.name}</p>
              <p className="text-[13px] text-muted">
                {fmt(sel.per.kcal * servings, 'kcal')} kcal · {fmt(sel.per.protein * servings)} g protein
              </p>
            </div>
            <Stepper label="servings" value={servings} onChange={setServings} step={0.5} min={0.5} max={20} />
          </div>
          <p className="mt-1 text-xs text-faint">1 = {sel.serving.label}</p>
          <button
            onClick={async () => {
              let food = sel;
              if (sel.category === 'ai') {
                // Keep it for next time (offline), under My foods.
                const { id: _id, category: _c, ...rest } = sel;
                void _id;
                void _c;
                food = await saveCustomFood({ ...rest, id: sel.id.replace(/^ai-/, 'mine-ai-') });
              }
              await logFromFood(food, servings, meal, date);
              toast(`${sel.name} added`);
              navigate('/health');
            }}
            className="mt-3 min-h-13 w-full rounded-2xl bg-ink font-bold text-lime"
          >
            Add to {MEAL_LABEL[meal]}
          </button>
        </section>
      ) : null}

      <Sheet open={creating} onClose={() => setCreating(false)} title="Create your own food">
        <CustomFoodForm
          initialName={q}
          onSaved={(f) => {
            setCreating(false);
            setCat('mine');
            setQ('');
            setSel(f);
            setServings(1);
            toast('Saved to My foods');
          }}
        />
      </Sheet>
    </div>
  );
}

function CustomFoodForm({ initialName, onSaved }: { initialName: string; onSaved: (f: FoodItem) => void }) {
  const [name, setName] = useState(initialName);
  const [label, setLabel] = useState('1 serving');
  const [v, setV] = useState({ kcal: '', protein: '', carbs: '', fat: '', fiber: '' });
  const [error, setError] = useState<string>();
  const num = (s: string) => (s.trim() === '' ? 0 : Number(s));
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return setError('Give it a name');
        const kcal = num(v.kcal);
        if (!(kcal > 0)) return setError('Calories are required');
        try {
          const f = await saveCustomFood({ name, aliases: [], serving: { label: label || '1 serving', grams: 0 }, per: { ...ZERO, kcal, protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat), fiber: num(v.fiber) } });
          onSaved(f);
        } catch {
          setError('Check the numbers — they look out of range.');
        }
      }}
    >
      <Field label="Name">
        <input className={inputClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Serving" hint="e.g. 1 ball, 1 bowl, 100 g">
        <input className={inputClass} value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        {(['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const).map((k) => (
          <Field key={k} label={k === 'kcal' ? 'kcal' : `${k} (g)`}>
            <input className={inputClass} inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(/[^\d.]/g, '') })} />
          </Field>
        ))}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <button type="submit" className="min-h-13 w-full rounded-2xl bg-ink font-bold text-lime">
        Save food
      </button>
      <p className="text-xs text-faint">Values are per serving.</p>
    </form>
  );
}
