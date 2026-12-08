import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileUp, KeyRound, Sparkles } from 'lucide-react';
import { pdfToBase64 } from '../services/foodPlan';
import { fileToBase64, VisionError } from '../services/vision';

export type PlanFile = { base64: string; mimeType: string };

/**
 * Shared "upload a plan" screen (food plans and training plans):
 * PDF / photo / screenshot read by Gemini, or pasted text read by Gemini or offline.
 */
export function PlanImport<T>({
  what,
  hasKey,
  placeholder,
  hint,
  readFile,
  readText,
  readOffline,
  onRead,
  onCancel,
}: {
  what: string;
  hasKey: boolean;
  placeholder: string;
  hint: string;
  readFile: (f: PlanFile, signal: AbortSignal) => Promise<T>;
  readText: (text: string, signal: AbortSignal) => Promise<T>;
  readOffline: (text: string) => Promise<{ plan: T | null; problems: string[] }>;
  onRead: (p: T) => void;
  onCancel?: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ msg: string; detail?: string }>();
  const [problems, setProblems] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  async function run(fn: (signal: AbortSignal) => Promise<T>) {
    setBusy(true);
    setError(undefined);
    setProblems([]);
    abortRef.current = new AbortController();
    try {
      onRead(await fn(abortRef.current.signal));
    } catch (e) {
      if (e instanceof VisionError) setError({ msg: e.message, detail: e.detail === 'cancelled' ? undefined : e.detail });
      else setError({ msg: `Could not read the ${what}. Try again, or paste it as text.`, detail: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className={`flex items-center gap-2 rounded-2xl p-3 text-sm ${hasKey ? 'bg-[#E6F4EA] text-accent' : 'bg-[#FFF4E0] text-[#6A4300]'}`}>
        {hasKey ? <CheckCircle2 size={18} /> : <KeyRound size={18} />}
        <span className="min-w-0 flex-1">{hasKey ? 'Gemini connected — PDF and photo upload ready.' : 'Gemini key not saved yet — needed for PDF / photo upload.'}</span>
        {!hasKey ? (
          <Link to="/health/me?ai=1" className="shrink-0 rounded-xl bg-ink px-3 py-1.5 text-xs font-bold text-lime">
            Set up
          </Link>
        ) : null}
      </div>

      <section className="card space-y-3 p-4">
        <p className="text-sm font-semibold">Upload your {what}</p>
        <p className="text-xs text-muted">PDF, screenshot or a photo of a printed sheet.</p>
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
              const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
              const file = isPdf ? await pdfToBase64(f) : await fileToBase64(f, 1600, 0.85);
              return readFile({ base64: file.base64, mimeType: file.mimeType }, signal);
            });
          }}
        />
        <button disabled={!hasKey || busy} onClick={() => fileRef.current?.click()} className="flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-ink font-bold text-lime disabled:opacity-40">
          <FileUp size={18} /> Choose PDF or photo
        </button>
      </section>

      <section className="card space-y-2.5 p-4">
        <p className="text-sm font-semibold">Or paste / type it</p>
        <textarea aria-label="Plan text" value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder={placeholder} className="w-full rounded-2xl border border-border bg-surface-2 p-3 text-sm" />
        <p className="text-[11px] text-faint">{hint}</p>
        <div className="flex gap-2">
          {hasKey ? (
            <button disabled={busy || !text.trim()} onClick={() => void run((signal) => readText(text, signal))} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-ink text-sm font-bold text-lime disabled:opacity-40">
              <Sparkles size={16} /> Read with Gemini
            </button>
          ) : null}
          <button
            disabled={busy || !text.trim()}
            onClick={async () => {
              setError(undefined);
              const r = await readOffline(text);
              setProblems(r.problems);
              if (r.plan) onRead(r.plan);
              else setError({ msg: 'Nothing recognised. Follow the example format, or use Gemini.' });
            }}
            className="min-h-12 flex-1 rounded-2xl bg-surface-2 text-sm font-semibold disabled:opacity-40"
          >
            Read {hasKey ? 'offline' : 'plan'}
          </button>
        </div>
      </section>

      {busy ? (
        <div role="status" className="card flex items-center justify-between p-4 text-sm">
          <span>Reading your {what}… (up to a minute for long PDFs)</span>
          <button onClick={() => abortRef.current?.abort()} className="font-semibold text-accent">
            Cancel
          </button>
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="rounded-2xl bg-[#FDECEA] p-3 text-sm text-danger">
          <p>{error.msg}</p>
          {error.detail ? <p className="mt-1 text-xs break-words opacity-80">Details: {error.detail}</p> : null}
        </div>
      ) : null}
      {problems.length ? <p className="rounded-2xl bg-[#FFF4E0] p-3 text-xs text-[#6A4300]">Skipped: {problems.join(', ')}.</p> : null}
      {onCancel ? (
        <button onClick={onCancel} className="w-full py-2 text-sm font-semibold text-muted">
          Keep current plan
        </button>
      ) : null}
    </div>
  );
}
