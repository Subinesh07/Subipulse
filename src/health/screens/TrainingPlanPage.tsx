import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import type { PlanItem } from '../data/plan';
import { getTrainingPlan, parseTypedTraining, readTrainingWithGemini, removeTrainingPlan, saveTrainingPlan, type TrainingPlan } from '../services/trainingPlan';
import { PlanImport } from '../components/PlanImport';
import { PageHeader } from '../components/bits';
import { useSettings } from '../components/useHealth';

const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function TrainingPlanPage() {
  const settings = useSettings();
  const saved = useLiveQuery(getTrainingPlan, []);
  const [draft, setDraft] = useState<TrainingPlan | null>(null);
  const [importing, setImporting] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  if (!settings || saved === undefined) return <div className="p-6 text-sm text-muted">Loading…</div>;
  const ai = settings.ai;
  const showImport = importing || (!saved && !draft);

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md space-y-3 px-4 pt-4 pb-28">
      <PageHeader title="Training plan" sub={draft ? 'Check it, then save' : saved ? saved.name : 'Upload your gym / running plan'} back="/health/train" />
      {draft ? (
        <>
          <WeekView plan={draft} onChange={setDraft} />
          <div className="pb-safe fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-md gap-2 border-t border-border bg-surface px-4 pt-3 pb-5">
            <button onClick={() => setDraft(null)} className="min-h-13 flex-1 rounded-2xl bg-surface-2 font-semibold">
              Discard
            </button>
            <button
              onClick={async () => {
                await saveTrainingPlan(draft);
                setDraft(null);
                setImporting(false);
                toast('Training plan saved');
                navigate('/health/train');
              }}
              className="min-h-13 flex-[2] rounded-2xl bg-ink font-bold text-lime"
            >
              Save plan
            </button>
          </div>
        </>
      ) : showImport ? (
        <>
          {!saved ? <p className="text-xs text-muted">Until you upload one, the Train tab shows a sample 6-day plan.</p> : null}
          <PlanImport<TrainingPlan>
            what="training plan"
            hasKey={!!ai.geminiKey.trim()}
            placeholder={'Monday: Chest + triceps\nBench press 4x8-10\nIncline dumbbell press 3x10-12\nPlank 3x45 sec\nTuesday: Easy run\nRun 25 min\nSunday: Rest'}
            hint="Start each day with “Monday:” or “Day 1:”. Write exercises as “name 3x10”, “name 3x8-12”, “Plank 3x45 sec” or “Run 25 min”."
            readFile={(file, signal) => readTrainingWithGemini({ file }, ai.geminiKey, ai.geminiModel, { signal })}
            readText={(text, signal) => readTrainingWithGemini({ text }, ai.geminiKey, ai.geminiModel, { signal })}
            readOffline={async (text) => parseTypedTraining(text)}
            onRead={setDraft}
            onCancel={saved ? () => setImporting(false) : undefined}
          />
        </>
      ) : saved ? (
        <>
          <WeekView plan={saved} onChange={(p) => void saveTrainingPlan(p)} />
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setImporting(true)} className="min-h-12 rounded-2xl bg-surface-2 text-sm font-semibold">
              Replace plan
            </button>
            <button
              onClick={async () => {
                if (!window.confirm('Remove your training plan? Logged sets stay. The Train tab goes back to the sample plan.')) return;
                await removeTrainingPlan();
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

const target = (i: PlanItem) => `${i.sets} × ${i.repsMin === i.repsMax ? i.repsMin : `${i.repsMin}–${i.repsMax}`} ${i.unit === 'reps each' ? 'reps each side' : i.unit}`;

function WeekView({ plan, onChange }: { plan: TrainingPlan; onChange: (p: TrainingPlan) => void }) {
  return (
    <>
      {plan.days.map((d) => (
        <section key={d.day} className="card p-4">
          <p className="text-xs font-semibold text-muted">{WD[d.day - 1]}</p>
          <p className="font-bold">{d.title}</p>
          {d.note ? <p className="mt-0.5 text-xs text-muted">{d.note}</p> : null}
          {d.items.length ? (
            <ul className="mt-2 divide-y divide-border">
              {d.items.map((it) => (
                <li key={it.id} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{it.name}</p>
                    <p className="text-xs text-muted">
                      {it.group} · {target(it)}
                      {it.note ? ` · ${it.note}` : ''}
                    </p>
                  </div>
                  <button
                    aria-label={`Remove ${it.name}`}
                    onClick={() =>
                      onChange({
                        ...plan,
                        days: plan.days.map((x) => {
                          if (x.day !== d.day) return x;
                          const items = x.items.filter((y) => y.id !== it.id);
                          return items.length ? { ...x, items } : { ...x, items, type: 'rest' as const, note: x.note ?? 'Rest day' };
                        }),
                      })
                    }
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-muted"
                  >
                    <X size={15} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-faint">Rest day</p>
          )}
        </section>
      ))}
      {plan.notes ? <p className="card p-4 text-xs text-muted">Notes: {plan.notes}</p> : null}
    </>
  );
}
