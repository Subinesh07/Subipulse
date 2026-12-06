import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { Barcode, Camera, Flame, Plus, Search, Star } from 'lucide-react';
import { Button, Field, inputClass } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { db } from '../data/db';
import { MEALS, MEAL_LABEL, type Meal } from '../domain/types';
import { fmt } from '../domain/nutrition';
import { logQuick, logSavedMeal, mealTotals } from '../services/food';
import { Pill } from '../components/bits';

export function LogSheetBody({ meal, date, onMeal, onDone }: { meal: Meal; date: string; onMeal: (m: Meal) => void; onDone: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const saved = useLiveQuery(() => db.savedMeals.orderBy('name').toArray(), []);
  const [quick, setQuick] = useState(false);
  const go = (path: string) => {
    onDone();
    navigate(`${path}?meal=${meal}&date=${date}`);
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 overflow-x-auto">
        {MEALS.map((m) => (
          <Pill key={m} active={m === meal} onClick={() => onMeal(m)}>
            {MEAL_LABEL[m]}
          </Pill>
        ))}
      </div>
      {quick ? (
        <QuickForm meal={meal} date={date} onDone={onDone} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Option dark icon={<Camera size={20} />} title="Snap a photo" sub="AI reads the plate" onClick={() => go('/health/scan')} />
            <Option icon={<Search size={20} />} title="Search" sub="Indian + packaged foods" onClick={() => go('/health/search')} />
            <Option icon={<Barcode size={20} />} title="Scan barcode" sub="Packets & bottles" onClick={() => go('/health/barcode')} />
            <Option icon={<Flame size={20} />} title="Quick calories" sub="Just kcal & protein" onClick={() => setQuick(true)} />
          </div>
          <section className="card p-4">
            <p className="text-[13px] font-semibold text-muted">Saved meals · one tap</p>
            {saved?.length === 0 ? <p className="mt-2 text-sm text-faint">Save a meal after logging it to reuse it here.</p> : null}
            {saved?.map((m) => {
              const t = mealTotals(m);
              return (
                <div key={m.id} className="flex items-center gap-3 border-t border-border py-2.5 first-of-type:mt-1">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-2 text-carbs">
                    <Star size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{m.name}</p>
                    <p className="text-xs text-muted">
                      {fmt(t.kcal, 'kcal')} kcal · {fmt(t.protein)} g protein
                    </p>
                  </div>
                  <button
                    aria-label={`Add ${m.name}`}
                    onClick={async () => {
                      await logSavedMeal(m, meal, date);
                      toast(`${m.name} added to ${MEAL_LABEL[meal]}`);
                      onDone();
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-lime"
                  >
                    <Plus size={18} />
                  </button>
                </div>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}

function Option({ icon, title, sub, onClick, dark }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void; dark?: boolean }) {
  return (
    <button onClick={onClick} className={`flex min-h-28 flex-col justify-between gap-2 rounded-[1.4rem] p-4 text-left ${dark ? 'bg-ink text-white' : 'card'}`}>
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${dark ? 'bg-lime text-ink' : 'bg-surface-2'}`}>{icon}</span>
      <span>
        <span className="block text-[15px] font-bold">{title}</span>
        <span className={`block text-xs ${dark ? 'text-[#B7C2BB]' : 'text-muted'}`}>{sub}</span>
      </span>
    </button>
  );
}

function QuickForm({ meal, date, onDone }: { meal: Meal; date: string; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [error, setError] = useState<string>();
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const k = Number(kcal);
        const p = Number(protein || 0);
        if (!(k > 0 && k < 5000)) return setError('Enter calories between 1 and 5000');
        if (!(p >= 0 && p < 300)) return setError('Protein must be 0–300 g');
        await logQuick(meal, name.trim(), k, p, 0, 0, date);
        toast('Added');
        onDone();
      }}
    >
      <Field label="What was it? (optional)">
        <input className={inputClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tea stall snack" />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Calories (kcal)" error={error}>
          <input className={inputClass} inputMode="numeric" value={kcal} onChange={(e) => setKcal(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
        <Field label="Protein (g)">
          <input className={inputClass} inputMode="numeric" value={protein} onChange={(e) => setProtein(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
      </div>
      <Button type="submit" size="lg" className="w-full">
        Add to {MEAL_LABEL[meal]}
      </Button>
    </form>
  );
}
