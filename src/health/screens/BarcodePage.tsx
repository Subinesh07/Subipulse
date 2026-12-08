import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Barcode, Camera } from 'lucide-react';
import { Field, inputClass } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { toLocalDate } from '../domain/dates';
import { fmt, scaleNutrients } from '../domain/nutrition';
import { MEALS, MEAL_LABEL, type Meal } from '../domain/types';
import { detectBarcodeInImage, lookupBarcode, type PackagedFood } from '../services/barcode';
import { addFoodLog } from '../services/food';
import { isNative, takePhoto } from '../services/camera';
import { PageHeader, Stepper } from '../components/bits';

export function BarcodePage() {
  const [params] = useSearchParams();
  const meal = (MEALS.includes(params.get('meal') as Meal) ? params.get('meal') : 'snack') as Meal;
  const date = params.get('date') ?? toLocalDate();
  const navigate = useNavigate();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string>();
  const [product, setProduct] = useState<PackagedFood | null>(null);
  const [servings, setServings] = useState(1);
  const [addedCount, setAddedCount] = useState(0);

  async function find(c: string) {
    setBusy(true);
    setMsg(undefined);
    setProduct(null);
    try {
      const p = await lookupBarcode(c);
      if (!p) setMsg('Not in the open food database yet. Use Quick calories from the label instead.');
      else {
        setProduct(p);
        setServings(1);
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Lookup failed');
    } finally {
      setBusy(false);
    }
  }

  async function fromPhoto(blob: Blob) {
    const found = await detectBarcodeInImage(blob);
    if (found) {
      setCode(found);
      await find(found);
    } else setMsg('Could not read a barcode in that photo. Type the numbers under the bars instead.');
  }

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md px-4 pt-4 pb-10">
      <PageHeader title="Scan barcode" sub={MEAL_LABEL[meal]} back="/health" />
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void fromPhoto(f); }} />
      <div className="space-y-3">
        <button
          onClick={async () => {
            if (isNative()) {
              const b = await takePhoto('camera');
              if (b) await fromPhoto(b);
            } else fileRef.current?.click();
          }}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-ink font-bold text-lime"
        >
          <Camera size={20} /> Photo of the barcode
        </button>
        <form
          className="card space-y-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void find(code);
          }}
        >
          <Field label="Or type the numbers under the bars">
            <input className={inputClass} inputMode="numeric" value={code} maxLength={14} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="e.g. 8901063010031" />
          </Field>
          <button type="submit" disabled={busy || code.length < 8} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-border font-semibold disabled:opacity-40">
            <Barcode size={18} /> {busy ? 'Looking up…' : 'Look up'}
          </button>
        </form>
        {msg ? <p role="status" className="rounded-2xl bg-[#FFF4E0] p-3 text-sm text-[#6A4300]">{msg}</p> : null}
        {product ? (
          <section className="card space-y-3 p-4">
            <div>
              <p className="text-base font-bold">{product.name}</p>
              <p className="text-xs text-muted">{product.brand ? `${product.brand} · ` : ''}per {product.servingLabel} · Open Food Facts</p>
            </div>
            <p className="text-sm">
              {fmt(product.per.kcal * servings, 'kcal')} kcal · P {fmt(product.per.protein * servings)} g · C {fmt(product.per.carbs * servings)} g · F {fmt(product.per.fat * servings)} g · Sodium {fmt(product.per.sodium * servings, 'mg')} mg
            </p>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted">Servings</span>
              <Stepper label="servings" value={servings} onChange={setServings} step={0.5} min={0.5} max={20} />
            </div>
            <button
              onClick={async () => {
                await addFoodLog({ meal, name: product.brand ? `${product.name} (${product.brand})` : product.name, quantity: servings, unitLabel: product.servingLabel, nutrients: scaleNutrients(product.per, servings), source: 'barcode' }, date);
                toast('Added — scan the next item or tap Done');
                setAddedCount((n) => n + 1);
                setProduct(null);
                setCode('');
                setServings(1);
              }}
              className="min-h-13 w-full rounded-2xl bg-ink font-bold text-lime"
            >
              Add to {MEAL_LABEL[meal]}
            </button>
          </section>
        ) : null}
        {addedCount && !product ? (
          <button onClick={() => navigate('/health')} className="min-h-13 w-full rounded-2xl bg-ink font-bold text-lime">
            Done · {addedCount} added to {MEAL_LABEL[meal]}
          </button>
        ) : null}
        <p className="text-center text-xs text-faint">Needs internet · data from the free Open Food Facts database</p>
      </div>
    </div>
  );
}
