import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, Droplet, Image as ImageIcon, Search, Trash2 } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { toLocalDate } from '../domain/dates';
import { addNutrients, fmt, fromPer100, pct } from '../domain/nutrition';
import { MEALS, MEAL_LABEL, ZERO, type Meal } from '../domain/types';
import { analyzePlate, fileToBase64, VisionError, type DetectedItem, type MealSource } from '../services/vision';
import { addFoodLogs, saveMeal } from '../services/food';
import { isNative, takePhoto } from '../services/camera';
import { Bar, PageHeader, Pill, Stepper } from '../components/bits';
import { useSettings } from '../components/useHealth';

type Row = DetectedItem;
const PORTIONS = [0.5, 1, 1.5, 2];

export function ScanPage() {
  const [params] = useSearchParams();
  const meal = (MEALS.includes(params.get('meal') as Meal) ? params.get('meal') : 'lunch') as Meal;
  const date = params.get('date') ?? toLocalDate();
  const settings = useSettings();
  const navigate = useNavigate();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string>();
  const [state, setState] = useState<'pick' | 'loading' | 'result' | 'error'>('pick');
  const [error, setError] = useState<{ msg: string; kind?: string; detail?: string | undefined }>();
  const [rows, setRows] = useState<Row[]>([]);
  const [portion, setPortion] = useState(1);
  const [source, setSource] = useState<MealSource>('home');
  const [note, setNote] = useState<string>();
  const [saveName, setSaveName] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [trying, setTrying] = useState<string>();
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (state !== 'loading') return;
    setElapsed(0);
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [state]);
  useEffect(() => () => abortRef.current?.abort(), []);

  async function handle(blob: Blob) {
    if (!settings) return;
    setState('loading');
    try {
      const img = await fileToBase64(blob);
      setPreview(img.previewUrl);
      abortRef.current = new AbortController();
      setTrying(undefined);
      const res = await analyzePlate(img.base64, img.mimeType, settings.ai.geminiKey, settings.ai.geminiModel, {
        signal: abortRef.current.signal,
        source,
        onAttempt: (m, n) => setTrying(n > 1 ? m : undefined),
      });
      if (!res.items.length) throw new VisionError(res.note || 'No food found in the photo. Try again with the whole plate in view.', 'parse');
      setRows(res.items);
      setNote(res.note);
      setPortion(1);
      setState('result');
    } catch (e) {
      if (e instanceof VisionError && e.detail === 'cancelled') {
        setState('pick');
        return;
      }
      setError(e instanceof VisionError ? { msg: e.message, kind: e.kind, detail: e.detail } : { msg: 'Could not read that photo. Try another one.' });
      setState('error');
    }
  }

  async function pick(source: 'camera' | 'gallery') {
    if (isNative()) {
      const blob = await takePhoto(source);
      if (blob) await handle(blob);
      return;
    }
    if (fileRef.current) {
      if (source === 'camera') fileRef.current.setAttribute('capture', 'environment');
      else fileRef.current.removeAttribute('capture');
      fileRef.current.click();
    }
  }

  // Every number is per-100 g × grams, so totals always equal the sum of the rows.
  const gramsOf = (r: Row) => Math.round(r.grams * portion);
  const nutr = (r: Row) => fromPer100(r.per100, gramsOf(r));
  const total = rows.reduce((acc, r) => addNutrients(acc, nutr(r)), { ...ZERO });
  const t = settings?.targets;

  async function log() {
    await addFoodLogs(
      rows.map((r) => {
        return { meal, name: r.name, quantity: 1, unitLabel: `${gramsOf(r)} g · ${r.portion}`, nutrients: nutr(r), source: 'photo' as const };
      }),
      date,
    );
    toast(`Logged to ${MEAL_LABEL[meal]}`);
    navigate('/health');
  }

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md px-4 pt-4 pb-10">
      <PageHeader title={state === 'result' ? 'Your plate' : 'Snap a meal'} sub={`${MEAL_LABEL[meal]}${state === 'result' ? ' · tap items to fix' : ''}`} back="/health" />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handle(f);
        }}
      />

      {state === 'pick' || state === 'error' ? (
        <div className="space-y-3">
          <div className="flex aspect-square flex-col items-center justify-center gap-3 rounded-[1.75rem] bg-ink p-6 text-center text-white">
            <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-lime text-ink">
              <Camera size={30} />
            </span>
            <p className="text-lg font-semibold">Fit the whole plate in the photo</p>
            <p className="text-sm text-[#B7C2BB]">Good light helps. You can fix every item afterwards.</p>
          </div>
          {state === 'error' && error ? (
            <div role="alert" className="rounded-2xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
              {error.msg}
              {error.detail ? <p className="mt-1.5 text-xs break-words opacity-80">Google says: {error.detail}</p> : null}
              {error.kind === 'no-key' || (error.kind === 'api' && /key|403|401|400/.test(error.detail ?? '')) ? (
                <button onClick={() => navigate('/health/me')} className="mt-2 block font-semibold underline">
                  Open Me → Photo AI
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface-2 p-1" role="group" aria-label="Where is this food from">
            {(['home', 'hotel'] as const).map((src) => (
              <button
                key={src}
                aria-pressed={source === src}
                onClick={() => setSource(src)}
                className={`min-h-11 rounded-xl text-sm font-semibold ${source === src ? 'bg-ink text-lime' : 'text-muted'}`}
              >
                {src === 'home' ? 'Homemade' : 'Hotel / outside'}
              </button>
            ))}
          </div>
          <button onClick={() => pick('camera')} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-ink text-base font-bold text-lime">
            <Camera size={20} /> Take photo
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => pick('gallery')} className="card flex min-h-12 items-center justify-center gap-2 text-sm font-semibold">
              <ImageIcon size={18} /> From gallery
            </button>
            <button onClick={() => navigate(`/health/search?meal=${meal}&date=${date}`)} className="card flex min-h-12 items-center justify-center gap-2 text-sm font-semibold">
              <Search size={18} /> Type instead
            </button>
          </div>
          <p className="text-center text-xs text-faint">Needs internet · uses your own free Gemini key</p>
        </div>
      ) : null}

      {state === 'loading' ? (
        <div className="space-y-3" aria-busy="true">
          {preview ? <img src={preview} alt="Your meal" className="aspect-[4/3] w-full rounded-[1.5rem] object-cover" /> : <div className="skeleton aspect-[4/3] w-full rounded-[1.5rem]" />}
          <p className="text-center text-sm text-muted" aria-live="polite">
            Reading your plate… {elapsed}s{trying ? ` · trying ${trying}` : ''}
          </p>
          {elapsed >= 12 ? <p className="text-center text-xs text-faint">Slow connection or busy server — the app switches to a faster model automatically.</p> : null}
          <button onClick={() => abortRef.current?.abort()} className="card min-h-12 w-full text-sm font-semibold">
            Cancel
          </button>
          <div className="skeleton h-28 w-full rounded-[1.5rem]" />
        </div>
      ) : null}

      {state === 'result' && t ? (
        <div className="space-y-3">
          {preview ? <img src={preview} alt="Your meal" className="aspect-[4/3] w-full rounded-[1.5rem] object-cover" /> : null}
          <section className="card p-4">
            <p className="text-[13px] font-semibold text-muted">Total estimate · {source === 'hotel' ? 'Hotel food' : 'Homemade'}</p>
            <p className="display mt-1 text-[30px] font-bold">
              {fmt(total.kcal, 'kcal')} <span className="text-sm font-medium text-muted">kcal</span>
            </p>
            <p className="text-xs text-faint">Photo estimates can be off by ±20%. Fix the grams below if you know them.</p>
            <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
              <Macro label="Protein" v={total.protein} color="var(--color-protein)" />
              <Macro label="Carbs" v={total.carbs} color="var(--color-carbs)" />
              <Macro label="Fat" v={total.fat} color="var(--color-fat)" />
            </div>
            <div className="mt-3 flex items-center gap-1.5">
              <span className="mr-1 text-xs text-muted">Portion</span>
              {PORTIONS.map((p) => (
                <Pill key={p} active={portion === p} onClick={() => setPortion(p)}>
                  {p === 0.5 ? '½×' : p === 1.5 ? '1½×' : `${p}×`}
                </Pill>
              ))}
            </div>
          </section>

          <section className="card p-4">
            <p className="text-[13px] font-semibold text-muted">What I see</p>
            {rows.map((r, i) => (
              <div key={i} className="border-t border-border py-3 first-of-type:mt-2">
                <div className="flex items-start gap-2">
                  <input
                    aria-label="Food name"
                    value={r.name}
                    onChange={(e) => setRows((xs) => xs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                    className="min-w-0 flex-1 rounded-lg bg-transparent text-sm font-semibold focus:bg-surface-2 focus:outline-none"
                  />
                  <button aria-label={`Remove ${r.name}`} onClick={() => setRows((xs) => xs.filter((_, j) => j !== i))} className="text-faint">
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <p className="text-xs text-muted">
                    {r.portion} · {fmt(nutr(r).kcal, 'kcal')} kcal · P {fmt(nutr(r).protein)} g{r.confidence === 'low' ? ' · unsure' : ''}
                  </p>
                  <Stepper label={`${r.name} grams`} value={r.grams} onChange={(v) => setRows((xs) => xs.map((x, j) => (j === i ? { ...x, grams: v } : x)))} step={10} min={10} max={1500} format={(v) => `${Math.round(v * portion)} g`} />
                </div>
              </div>
            ))}
            {rows.length === 0 ? <p className="mt-2 text-sm text-faint">All items removed.</p> : null}
          </section>

          <section className="card p-4">
            <p className="text-[13px] font-semibold text-muted">Micronutrients</p>
            <div className="mt-2.5 grid grid-cols-2 gap-1.5">
              <Micro label="Fibre" v={`${fmt(total.fiber)} g`} p={pct(total.fiber, t.fiber)} />
              <Micro label="Sugar" v={`${fmt(total.sugar)} g`} p={pct(total.sugar, t.sugarMax)} warn />
              <Micro label="Sodium" v={`${fmt(total.sodium, 'mg')} mg`} p={pct(total.sodium, t.sodiumMax)} warn />
              <Micro label="Sat. fat" v={`${fmt(total.satFat)} g`} p={pct(total.satFat, t.satFatMax)} warn />
              <Micro label="Iron" v={`${fmt(total.iron)} mg`} p={pct(total.iron, t.iron)} />
              <Micro label="Calcium" v={`${fmt(total.calcium, 'mg')} mg`} p={pct(total.calcium, t.calcium)} />
              <Micro label="Potassium" v={`${fmt(total.potassium, 'mg')} mg`} p={pct(total.potassium, t.potassium)} />
              <Micro label="Vitamin C" v={`${fmt(total.vitC)} mg`} p={pct(total.vitC, t.vitC)} />
            </div>
          </section>

          {total.sodium > t.sodiumMax * 0.4 || note ? (
            <div className="flex gap-2.5 rounded-2xl bg-[#FFF4E0] p-3 text-[13px] leading-snug text-[#6A4300]">
              <Droplet size={18} className="shrink-0 text-carbs" />
              <p>
                {total.sodium > t.sodiumMax * 0.4 ? `This meal is ${pct(total.sodium, t.sodiumMax)}% of your daily sodium — an extra glass of water helps. ` : ''}
                {note ? `${note} ` : ''}Photo estimates can be off by 20–30%.
              </p>
            </div>
          ) : null}

          <div className="flex gap-2">
            <button disabled={!rows.length} onClick={log} className="min-h-14 flex-[2] rounded-2xl bg-ink text-[15px] font-bold text-lime disabled:opacity-40">
              Log to {MEAL_LABEL[meal]}
            </button>
            <button
              disabled={!rows.length}
              onClick={() => setSaveName(rows.map((r) => r.name).slice(0, 2).join(' + '))}
              className="card min-h-14 flex-1 text-sm font-semibold disabled:opacity-40"
            >
              Save meal
            </button>
          </div>
          {saveName !== null ? (
            <form
              className="card flex gap-2 p-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!saveName.trim()) return;
                await saveMeal(saveName, rows.map((r) => ({ name: r.name, quantity: 1, unitLabel: `${gramsOf(r)} g · ${r.portion}`, nutrients: nutr(r) })));
                setSaveName(null);
                toast('Saved for one-tap logging');
              }}
            >
              <label className="sr-only" htmlFor="meal-name">Meal name</label>
              <input id="meal-name" autoFocus value={saveName} maxLength={60} onChange={(e) => setSaveName(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-border px-3 text-sm" />
              <button type="submit" className="rounded-xl bg-ink px-4 text-sm font-bold text-lime">Save</button>
            </form>
          ) : null}
          <button onClick={() => setState('pick')} className="w-full py-2 text-sm text-muted underline">
            Retake photo
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Macro({ label, v, color }: { label: string; v: number; color: string }) {
  return (
    <div className="rounded-2xl bg-bg px-1 py-2.5">
      <span className="mx-auto mb-1.5 block h-2 w-2 rounded-full" style={{ background: color }} />
      <p className="text-[17px] font-bold">{fmt(v)} g</p>
      <p className="text-[11px] text-muted">{label}</p>
    </div>
  );
}

function Micro({ label, v, p, warn }: { label: string; v: string; p: number; warn?: boolean }) {
  return (
    <div className="rounded-2xl bg-bg p-2.5">
      <div className="flex justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-bold">{v}</span>
      </div>
      <Bar className="mt-1.5 h-1.5" value={p} color={warn && p > 50 ? 'var(--color-carbs)' : 'var(--color-accent)'} />
      <p className="mt-1 text-[11px] text-faint">{p}% of {warn ? 'limit' : 'day'}</p>
    </div>
  );
}
