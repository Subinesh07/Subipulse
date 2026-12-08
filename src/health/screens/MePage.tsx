import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { Bell, Download, ExternalLink, Grid2x2, KeyRound, Trash2, Upload, X } from 'lucide-react';
import { Field, Sheet, Skeleton, inputClass } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { DEFAULT_TARGETS, type Targets } from '../domain/types';
import { getPlan } from '../services/foodPlan';
import { getTrainingPlan } from '../services/trainingPlan';
import { getProfile, setAi, setProfile, setReminders, setTargets, type Reminders } from '../services/settings';
import { ACTIVITY, GOAL, calcTargets, validDetails, type Activity, type Goal } from '../domain/targets';
import { applyReminders, remindersSupported } from '../services/reminders';
import { testKey } from '../services/vision';
import { deleteAll, exportAll, foodLogCsv, restoreBackup } from '../services/data';
import { exportTextFile } from '../services/exportFile';
import { PageHeader } from '../components/bits';
import { useSettings } from '../components/useHealth';

export function MePage() {
  const s = useSettings();
  const foodPlan = useLiveQuery(getPlan, []);
  const training = useLiveQuery(getTrainingPlan, []);
  const toast = useToast();
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [params] = useSearchParams();
  const [aiOpen, setAiOpen] = useState(params.get('ai') === '1');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [newPref, setNewPref] = useState('');
  const [name, setName] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [age, setAge] = useState('');
  const [goalW, setGoalW] = useState('');
  const restoreRef = useRef<HTMLInputElement>(null);
  const [restoreMsg, setRestoreMsg] = useState<{ ok: boolean; text: string }>();
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);

  async function doExport(kind: 'csv' | 'json') {
    setExporting(kind);
    try {
      const day = new Date().toISOString().slice(0, 10);
      const r = kind === 'csv'
        ? await exportTextFile(`subipulse-food-${day}.csv`, (await foodLogCsv()) || 'No food logged yet', 'text/csv')
        : await exportTextFile(`subipulse-backup-${day}.json`, JSON.stringify(await exportAll(), null, 2), 'application/json');
      if (r === 'saved') toast('Saved to Downloads');
      else if (r === 'shared') toast('File ready — saved or sent');
    } catch {
      toast('Export failed. Try again.', 'error');
    } finally {
      setExporting(null);
    }
  }

  const loaded = useRef(false);
  useEffect(() => {
    // Fill the text boxes once; afterwards they belong to the user (saving one must not wipe another mid-typing).
    if (s && !loaded.current) {
      loaded.current = true;
      setName(s.profile.name);
      setHeight(s.profile.heightCm ? String(s.profile.heightCm) : '');
      setWeight(s.profile.weightKg ? String(s.profile.weightKg) : '');
      setAge(s.profile.age ? String(s.profile.age) : '');
      setGoalW(s.targets.weightMax > 0 ? String(s.targets.weightMax) : '');
    }
  }, [s?.profile.name, s?.profile.heightCm, s?.profile.weightKg, s?.profile.age]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return <Skeleton className="h-64 w-full" />;
  const t = s.targets;

  async function saveProfile(patch: Partial<NonNullable<typeof s>["profile"]>) {
    try {
      await setProfile({ ...(await getProfile()), ...patch });
    } catch {
      toast('Check the value — weight 30–250 kg, height 120–230 cm, age 14–90', 'error');
    }
  }
  const p = s.profile;
  const details = { weightKg: p.weightKg ?? undefined, heightCm: p.heightCm ?? undefined, age: p.age ?? undefined, sex: p.sex, activity: p.activity, goal: p.goal };
  const calc = validDetails(details) ? calcTargets(details, t) : null;
  const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));

  async function toggleReminder(key: keyof Omit<Reminders, 'sleepTime'>) {
    const next = { ...s!.reminders, [key]: !s!.reminders[key] };
    await setReminders(next);
    if (remindersSupported()) {
      const ok = await applyReminders(next);
      if (!ok) toast('Allow notifications for SubiPulse in phone settings', 'error');
    }
  }

  return (
    <div className="space-y-3">
      <PageHeader title="Me" sub="Targets, plan & settings" right={<Link to="/" aria-label="All departments" className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-surface"><Grid2x2 size={20} /></Link>} />

      <section className="grid grid-cols-3 gap-2 rounded-[1.6rem] bg-ink p-4 text-center text-white">
        <div><p className="text-xl font-bold">{t.weightMax > 0 ? (t.weightMin === t.weightMax ? t.weightMax : `${t.weightMin}–${t.weightMax}`) : '—'}</p><p className="text-[11px] text-[#B7C2BB]">kg goal</p></div>
        <div><p className="text-xl font-bold">{t.proteinMin}–{t.proteinMax}</p><p className="text-[11px] text-[#B7C2BB]">g protein</p></div>
        <div><p className="text-xl font-bold">{t.sleepMin}–{t.sleepMax}</p><p className="text-[11px] text-[#B7C2BB]">h sleep</p></div>
      </section>

      <section className="card space-y-3 p-4">
        <p className="text-[13px] font-semibold text-muted">Your details</p>
        <Field label="Name">
          <input className={inputClass} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => saveProfile({ name: name.trim() })} />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Weight (kg)">
            <input className={inputClass} inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d.]/g, ''))} onBlur={() => saveProfile({ weightKg: numOrNull(weight) })} />
          </Field>
          <Field label="Height (cm)">
            <input className={inputClass} inputMode="numeric" value={height} onChange={(e) => setHeight(e.target.value.replace(/\D/g, ''))} onBlur={() => saveProfile({ heightCm: numOrNull(height) })} />
          </Field>
          <Field label="Age">
            <input className={inputClass} inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, ''))} onBlur={() => saveProfile({ age: numOrNull(age) })} />
          </Field>
        </div>
        <Field label="Goal weight (kg)" hint="optional">
          <input
            className={inputClass}
            inputMode="decimal"
            value={goalW}
            onChange={(e) => setGoalW(e.target.value.replace(/[^\d.]/g, ''))}
            onBlur={async () => {
              const g = goalW.trim() === '' ? 0 : Number(goalW);
              if (g !== 0 && !(g >= 30 && g <= 250)) return toast('Goal weight must be 30–250 kg', 'error');
              await setTargets({ ...t, weightMin: g, weightMax: g });
            }}
          />
        </Field>
        <Choice label="Sex" value={p.sex} options={[['male', 'Male'], ['female', 'Female']]} onChange={(v) => saveProfile({ sex: v })} />
        <Choice label="Activity" value={p.activity} options={(Object.keys(ACTIVITY) as Activity[]).map((k) => [k, ACTIVITY[k].label])} onChange={(v) => saveProfile({ activity: v })} />
        <p className="-mt-1.5 text-xs text-faint">{ACTIVITY[p.activity].hint}</p>
        <Choice label="Goal" value={p.goal} options={(Object.keys(GOAL) as Goal[]).map((k) => [k, GOAL[k].label])} onChange={(v) => saveProfile({ goal: v })} />
        <label className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-3 text-sm">
          <span>
            <span className="block font-semibold">Calculate targets from these</span>
            <span className="block text-xs text-muted">Updates calories, protein, carbs, fat, fibre and water when you change them</span>
          </span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--color-accent)]" checked={p.autoTargets} onChange={(e) => saveProfile({ autoTargets: e.target.checked })} />
        </label>
        {!calc ? <p className="text-xs text-muted">Enter weight, height and age to calculate your targets.</p> : null}
      </section>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-semibold text-muted">Daily targets {p.autoTargets && calc ? '· calculated' : '· set by you'}</p>
          <button onClick={() => setTargetsOpen(true)} className="rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold">Edit</button>
        </div>
        <Row k="Calories" v={`${t.kcal.toLocaleString('en-IN')} kcal`} />
        <Row k="Protein" v={`${t.proteinMin}–${t.proteinMax} g`} />
        <Row k="Carbs · Fat" v={`${t.carbs} g · ${t.fat} g`} />
        <Row k="Water" v={`${t.waterMl / 1000} L`} />
        <Row k="Fibre" v={`${t.fiber} g`} />
        <Row k="Sodium limit" v={`${t.sodiumMax.toLocaleString('en-IN')} mg`} />
        {calc ? (
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer font-semibold text-accent">How these are calculated</summary>
            <div className="mt-2 space-y-1 leading-relaxed">
              <p>Resting burn (Mifflin-St Jeor): <b>{calc.bmr.toLocaleString('en-IN')} kcal</b>. × {ACTIVITY[p.activity].factor} for activity = <b>{calc.tdee.toLocaleString('en-IN')} kcal</b> maintenance{GOAL[p.goal].delta ? `, ${GOAL[p.goal].delta > 0 ? '+' : ''}${GOAL[p.goal].delta} for ${GOAL[p.goal].label.toLowerCase()}` : ''}.</p>
              <p>Protein 1.4–1.8 g per kg body weight · fat 27% of calories · carbs fill the rest.</p>
              <p>Fibre 14 g per 1000 kcal · water 35 ml per kg · sodium under 2000 mg (WHO; 1 tsp salt ≈ 2300 mg sodium).</p>
              <p>BMI {calc.bmi}.{!p.autoTargets ? ' Auto-calculate is off — turn it on above to apply these.' : ''}</p>
            </div>
          </details>
        ) : null}
      </section>

      <section className="card p-4">
        <p className="text-[13px] font-semibold text-muted">Food preferences</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {s.profile.preferences.map((p) => (
            <span key={p} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-ink pr-1.5 pl-3.5 text-[13px] font-semibold text-white">
              {p}
              <button aria-label={`Remove ${p}`} onClick={() => saveProfile({ preferences: s.profile.preferences.filter((x) => x !== p) })} className="flex h-7 w-7 items-center justify-center rounded-full">
                <X size={14} />
              </button>
            </span>
          ))}
        </div>
        <form className="mt-2.5 flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = newPref.trim(); if (v && !s.profile.preferences.includes(v)) void saveProfile({ preferences: [...s.profile.preferences, v] }); setNewPref(''); }}>
          <label className="sr-only" htmlFor="pref">Add preference</label>
          <input id="pref" className={inputClass} value={newPref} maxLength={40} onChange={(e) => setNewPref(e.target.value)} placeholder="Add, e.g. Vegetarian on Tuesdays" />
          <button type="submit" className="rounded-2xl bg-ink px-4 text-sm font-bold text-lime">Add</button>
        </form>
      </section>

      <Link to="/health/plan" className="card flex items-center justify-between gap-3 p-4">
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-muted">Food plan</span>
          <span className="block truncate text-sm font-semibold">{foodPlan ? `${foodPlan.name} · ${foodPlan.days.length} ${foodPlan.days.length === 1 ? 'day' : 'days'}` : 'Upload your diet chart (PDF, photo or text)'}</span>
        </span>
        <span className="shrink-0 rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold">{foodPlan ? 'View' : 'Upload'}</span>
      </Link>

      <Link to="/health/training-plan" className="card flex items-center justify-between gap-3 p-4">
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-muted">Training plan</span>
          <span className="block truncate text-sm font-semibold">{training ? training.name : 'Sample 6-day plan — upload your own (PDF, photo or text)'}</span>
        </span>
        <span className="shrink-0 rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold">{training ? 'View' : 'Upload'}</span>
      </Link>

      <section className="card p-4">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-muted"><Bell size={15} /> Reminders</p>
        <Toggle label="Meal reminders (9:30, 14:00, 21:00)" on={s.reminders.meals} onToggle={() => toggleReminder('meals')} />
        <Toggle label="Water nudges (5 a day)" on={s.reminders.water} onToggle={() => toggleReminder('water')} />
        <Toggle label={`Sleep wind-down (${s.reminders.sleepTime})`} on={s.reminders.sleep} onToggle={() => toggleReminder('sleep')} />
        {!remindersSupported() ? <p className="mt-2 text-xs text-faint">Reminders work in the installed Android app.</p> : null}
      </section>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-muted"><KeyRound size={15} /> Photo AI</p>
          <button onClick={() => setAiOpen(true)} className="rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold">{s.ai.geminiKey ? 'Change' : 'Set up'}</button>
        </div>
        <Row k="Status" v={s.ai.geminiKey ? 'Key saved on this phone' : 'Not set up'} />
        <Row k="Model" v={s.ai.geminiModel} />
      </section>

      <section className="card space-y-2 p-4">
        <p className="text-[13px] font-semibold text-muted">Your data</p>
        <button disabled={exporting !== null} onClick={() => doExport('csv')} className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-border px-4 text-sm font-semibold">
          <Download size={16} /> {exporting === 'csv' ? 'Preparing…' : 'Export food log (CSV)'}
        </button>
        <button disabled={exporting !== null} onClick={() => doExport('json')} className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-border px-4 text-sm font-semibold">
          <Download size={16} /> {exporting === 'json' ? 'Preparing…' : 'Full backup (JSON, without photos & API key)'}
        </button>
        <input
          ref={restoreRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-hidden
          tabIndex={-1}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const r = await restoreBackup(await f.text());
              const parts = Object.entries(r.tables).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`);
              setRestoreMsg({ ok: true, text: parts.length ? `Restored: ${parts.join(', ')}.` : 'Backup was empty — nothing to restore.' });
              toast('Backup restored');
            } catch (err) {
              setRestoreMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not read that file.' });
            }
          }}
        />
        <button onClick={() => restoreRef.current?.click()} className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-border px-4 text-sm font-semibold">
          <Upload size={16} /> Restore from backup file
        </button>
        {restoreMsg ? <p role="status" className={`text-sm ${restoreMsg.ok ? 'text-accent' : 'text-danger'}`}>{restoreMsg.text}</p> : null}
        <button onClick={() => setDeleteOpen(true)} className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-danger/30 bg-danger/5 px-4 text-sm font-semibold text-danger">
          <Trash2 size={16} /> Delete all data
        </button>
        <p className="text-xs text-faint">Export opens your phone's share menu — pick Files or Drive to save it, or WhatsApp/Gmail to send it. Restoring merges with what's already here — nothing is deleted, and restoring the same file twice is safe. Everything stays on this phone; only photo logging, AI food search and barcode lookup use the internet.</p>
      </section>
      <p className="pb-2 text-center text-xs text-faint">SubiPulse 1.0</p>

      <Sheet open={targetsOpen} onClose={() => setTargetsOpen(false)} title="Daily targets">
        <TargetsForm initial={t} onSave={async (next) => { try { await setTargets(next); const cur = await getProfile(); if (cur.autoTargets) await setProfile({ ...cur, autoTargets: false }); setTargetsOpen(false); toast('Targets saved — auto-calculate turned off'); } catch { toast('Check the numbers (max must be ≥ min)', 'error'); } }} />
      </Sheet>
      <Sheet open={aiOpen} onClose={() => setAiOpen(false)} title="Photo AI setup">
        <AiForm initialKey={s.ai.geminiKey} initialModel={s.ai.geminiModel} onSave={async (k, m) => { await setAi({ geminiKey: k, geminiModel: m }); setAiOpen(false); toast('Saved'); }} />
      </Sheet>
      <Sheet open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete everything?">
        <DeleteForm onConfirm={async () => { await deleteAll(); setDeleteOpen(false); toast('All data deleted'); }} />
      </Sheet>
    </div>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-muted">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`min-h-10 rounded-xl px-3 text-sm font-semibold ${value === v ? 'bg-ink text-lime' : 'bg-surface-2 text-muted'}`}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex min-h-11 items-center justify-between border-t border-border text-sm first-of-type:mt-2">
      <span>{k}</span>
      <span className="text-right font-medium text-muted">{v}</span>
    </div>
  );
}

function Toggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={onToggle} className="flex min-h-12 w-full items-center justify-between border-t border-border text-left text-sm first-of-type:mt-2">
      <span className="pr-3">{label}</span>
      <span aria-hidden className={`flex h-7 w-12 items-center rounded-full p-0.5 transition-colors ${on ? 'justify-end bg-accent' : 'bg-border'}`}>
        <span className="h-6 w-6 rounded-full bg-white shadow" />
      </span>
    </button>
  );
}

const TARGET_FIELDS: { key: keyof Targets; label: string }[] = [
  { key: 'kcal', label: 'Calories (kcal)' }, { key: 'proteinMin', label: 'Protein min (g)' }, { key: 'proteinMax', label: 'Protein max (g)' },
  { key: 'carbs', label: 'Carbs (g)' }, { key: 'fat', label: 'Fat (g)' }, { key: 'waterMl', label: 'Water (ml)' },
  { key: 'fiber', label: 'Fibre (g)' }, { key: 'sodiumMax', label: 'Sodium limit (mg)' }, { key: 'sleepMin', label: 'Sleep min (h)' },
  { key: 'sleepMax', label: 'Sleep max (h)' }, { key: 'weightMin', label: 'Weight min (kg)' }, { key: 'weightMax', label: 'Weight max (kg)' },
];

function TargetsForm({ initial, onSave }: { initial: Targets; onSave: (t: Targets) => void }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, String(x)])));
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)])) as unknown as Targets); }}>
      <div className="grid grid-cols-2 gap-2">
        {TARGET_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <input className={inputClass} inputMode="decimal" value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value.replace(/[^\d.]/g, '') })} />
          </Field>
        ))}
      </div>
      <button type="submit" className="min-h-13 w-full rounded-2xl bg-ink font-bold text-lime">Save targets</button>
      <button type="button" onClick={() => setV(Object.fromEntries(Object.entries(DEFAULT_TARGETS).map(([k, x]) => [k, String(x)])))} className="w-full py-2 text-sm text-muted underline">
        Reset to plan defaults
      </button>
    </form>
  );
}

function AiForm({ initialKey, initialModel, onSave }: { initialKey: string; initialModel: string; onSave: (k: string, m: string) => void }) {
  const [key, setKey] = useState(initialKey);
  const [model, setModel] = useState(initialModel);
  const [test, setTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'bad'; msg?: string }>({ state: 'idle' });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(key.trim(), model.trim() || initialModel); }}>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
        <li>Open Google AI Studio and sign in with a Google account.</li>
        <li>Tap <b>Create API key</b> and copy it.</li>
        <li>Paste it below. It stays only on this phone.</li>
      </ol>
      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-sm font-semibold text-accent">
        Open aistudio.google.com/apikey <ExternalLink size={14} />
      </a>
      <Field label="Gemini API key">
        <input className={inputClass} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your key" />
      </Field>
      <Field label="Model" hint="Google renames models now and then — if photo logging says the model changed, update this.">
        <input className={inputClass} value={model} onChange={(e) => setModel(e.target.value)} />
      </Field>
      <p className="text-xs text-faint">The free tier has daily limits, and Google may use free-tier requests to improve its products. Default is the fast Flash-Lite model. If it is busy or slow, the app automatically tries other models.</p>
      <button
        type="button"
        disabled={test.state === 'busy' || !key.trim()}
        onClick={async () => {
          setTest({ state: 'busy' });
          const err = await testKey(key, model || initialModel);
          if (!err) await setAi({ geminiKey: key.trim(), geminiModel: model.trim() || initialModel }); // a working key is saved right away
          setTest(err ? { state: 'bad', msg: err } : { state: 'ok', msg: 'Key works — saved. Photo AI, food search and plan upload are ready.' });
        }}
        className="min-h-12 w-full rounded-2xl border border-border font-semibold disabled:opacity-40"
      >
        {test.state === 'busy' ? 'Testing…' : 'Test key'}
      </button>
      {test.msg ? <p role="status" className={`text-sm break-words ${test.state === 'ok' ? 'text-accent' : 'text-danger'}`}>{test.msg}</p> : null}
      <button type="submit" className="min-h-13 w-full rounded-2xl bg-ink font-bold text-lime">Save</button>
    </form>
  );
}

function DeleteForm({ onConfirm }: { onConfirm: () => void }) {
  const [text, setText] = useState('');
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">This permanently deletes all food logs, workouts, sleep, weight, photos and settings on this phone. Type <b className="text-text">DELETE</b> to confirm.</p>
      <label className="sr-only" htmlFor="del">Type DELETE to confirm</label>
      <input id="del" className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
      <button disabled={text !== 'DELETE'} onClick={onConfirm} className="min-h-13 w-full rounded-2xl bg-danger font-bold text-white disabled:opacity-40">Delete permanently</button>
    </div>
  );
}
