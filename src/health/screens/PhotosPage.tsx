import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2 } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { db } from '../data/db';
import { parseDate, toLocalDate } from '../domain/dates';
import { POSES, POSE_GUIDE, type BodyPhoto, type Pose } from '../domain/types';
import { deleteBodyPhoto, saveBodyPhoto } from '../services/body';
import { fileToBase64 } from '../services/vision';
import { isNative, takePhoto } from '../services/camera';
import { PageHeader, Pill } from '../components/bits';

const POSE_LABEL: Record<Pose, string> = { front: 'Front', side: 'Side', back: 'Back' };
const fmtDate = (d: string) => parseDate(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function PhotosPage() {
  const today = toLocalDate();
  const toast = useToast();
  const photos = useLiveQuery(() => db.photos.orderBy('date').reverse().toArray(), []);
  const [pose, setPose] = useState<Pose>('front');
  const [compareA, setCompareA] = useState<string>();
  const [compareB, setCompareB] = useState<string>();
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingPose = useRef<Pose>('front');

  const dates = [...new Set((photos ?? []).map((p) => p.date))];
  const find = (date: string | undefined, p: Pose) => photos?.find((x) => x.date === date && x.pose === p);
  const a = compareA ?? dates.at(-1);
  const b = compareB ?? dates[0];

  async function save(blob: Blob, p: Pose) {
    setBusy(true);
    try {
      const img = await fileToBase64(blob, 1080);
      await saveBodyPhoto(p, img.previewUrl, today);
      toast(`${POSE_LABEL[p]} photo saved`);
    } catch {
      toast('Could not save that photo', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function capture(p: Pose) {
    pendingPose.current = p;
    if (isNative()) {
      const blob = await takePhoto('camera', true);
      if (blob) await save(blob, p);
    } else fileRef.current?.click();
  }

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md px-4 pt-4 pb-10">
      <PageHeader title="Body progress" sub="Same poses, same spot, every 2–4 weeks" back="/health/progress" />
      <input ref={fileRef} type="file" accept="image/*" capture="user" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void save(f, pendingPose.current); }} />

      <section className="card p-4">
        <p className="text-[13px] font-semibold text-muted">Today · {fmtDate(today)}</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {POSES.map((p) => {
            const ph = find(today, p);
            return (
              <button key={p} disabled={busy} onClick={() => capture(p)} className="flex aspect-[3/4] flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border-2 border-dashed border-border bg-bg text-xs font-semibold text-muted" aria-label={`${ph ? 'Retake' : 'Take'} ${POSE_LABEL[p]} photo`}>
                {ph ? <img src={ph.dataUrl} alt={`${POSE_LABEL[p]} today`} className="h-full w-full object-cover" /> : (<><PoseFigure pose={p} /><span>{POSE_LABEL[p]}</span></>)}
              </button>
            );
          })}
        </div>
        <ul className="mt-3 space-y-1 text-xs text-muted">
          {POSES.map((p) => (
            <li key={p}>
              <b className="text-text">{POSE_LABEL[p]}:</b> {POSE_GUIDE[p]}
            </li>
          ))}
          <li>Same light, same distance (phone at chest height, ~2 m away), relaxed — not flexed.</li>
        </ul>
      </section>

      {dates.length >= 1 ? (
        <section className="card mt-3 p-4">
          <p className="text-[13px] font-semibold text-muted">Compare</p>
          <div className="mt-2 flex gap-1.5">
            {POSES.map((p) => (
              <Pill key={p} active={pose === p} onClick={() => setPose(p)}>
                {POSE_LABEL[p]}
              </Pill>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <ComparePane label="Before" date={a} dates={dates} onDate={setCompareA} photo={find(a, pose)} />
            <ComparePane label="After" date={b} dates={dates} onDate={setCompareB} photo={find(b, pose)} />
          </div>
        </section>
      ) : null}

      {photos && photos.length > 0 ? (
        <section className="card mt-3 p-4">
          <p className="text-[13px] font-semibold text-muted">All photos</p>
          {dates.map((d) => (
            <div key={d} className="border-t border-border py-3 first-of-type:mt-2">
              <p className="mb-2 text-xs font-semibold">{fmtDate(d)}{find(d, 'front')?.weightKg ?? find(d, 'side')?.weightKg ? ` · ${find(d, 'front')?.weightKg ?? find(d, 'side')?.weightKg} kg` : ''}</p>
              <div className="grid grid-cols-3 gap-2">
                {POSES.map((p) => {
                  const ph = find(d, p);
                  return ph ? <Thumb key={p} photo={ph} onDelete={() => deleteBodyPhoto(ph.id)} /> : <div key={p} className="aspect-[3/4] rounded-xl bg-surface-2" />;
                })}
              </div>
            </div>
          ))}
        </section>
      ) : null}
      <p className="mt-4 text-center text-xs text-faint">Photos never leave this phone and are not sent to any AI.</p>
    </div>
  );
}

function ComparePane({ label, date, dates, onDate, photo }: { label: string; date?: string | undefined; dates: string[]; onDate: (d: string) => void; photo?: BodyPhoto | undefined }) {
  return (
    <div>
      <label className="text-[11px] font-semibold text-muted">
        {label}
        <select value={date ?? ''} onChange={(e) => onDate(e.target.value)} className="mt-1 block min-h-10 w-full rounded-xl border border-border bg-surface px-2 text-xs">
          {dates.map((d) => (
            <option key={d} value={d}>{fmtDate(d)}</option>
          ))}
        </select>
      </label>
      <div className="mt-2 aspect-[3/4] overflow-hidden rounded-xl bg-surface-2">
        {photo ? <img src={photo.dataUrl} alt={`${label} photo`} className="h-full w-full object-cover" /> : <p className="flex h-full items-center justify-center p-2 text-center text-xs text-faint">No photo for this pose</p>}
      </div>
      {photo?.weightKg ? <p className="mt-1 text-center text-xs text-muted">{photo.weightKg} kg</p> : null}
    </div>
  );
}

function Thumb({ photo, onDelete }: { photo: BodyPhoto; onDelete: () => void }) {
  return (
    <div className="relative aspect-[3/4] overflow-hidden rounded-xl">
      <img src={photo.dataUrl} alt={`${photo.pose} ${photo.date}`} className="h-full w-full object-cover" />
      <button onClick={onDelete} aria-label="Delete photo" className="absolute top-1 right-1 flex h-8 w-8 items-center justify-center rounded-lg bg-ink/70 text-white">
        <Trash2 size={14} />
      </button>
    </div>
  );
}

/** Simple outline showing the pose to stand in. */
function PoseFigure({ pose }: { pose: Pose }) {
  return (
    <svg width="44" height="70" viewBox="0 0 44 70" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      {pose === 'side' ? (
        <>
          <circle cx="22" cy="8" r="6" />
          <path d="M22 14v26M22 40l-3 26M22 40l3 26M22 20l2 18" />
        </>
      ) : (
        <>
          <circle cx="22" cy="8" r="6" />
          <path d="M22 14v26M22 20l-12 16M22 20l12 16M22 40l-7 26M22 40l7 26" />
          {pose === 'back' ? <path d="M17 24h10" strokeDasharray="2 2" /> : null}
        </>
      )}
    </svg>
  );
}
