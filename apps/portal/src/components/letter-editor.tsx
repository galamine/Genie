import type { LetterLayout } from '@genie/profile';
import { drawLetter, LETTER_FIELDS, LETTER_WIDTH, type LetterField, type LetterValues, type LetterWidths } from '@genie/profile/letter-draw';
import { cn } from 'cn';
import { Check } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ErrorNote } from '@/components/bits';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

const LABEL: Record<LetterField, string> = { name: 'Name', nationality: 'Nationality', passportNumber: 'Passport number', dateOfBirth: 'Date of birth' };
const SAMPLE: LetterValues = { name: 'RAHUL KRISHNAN NAIR', nationality: 'الهند', passportNumber: 'Z4821937', dateOfBirth: '14-03-1990' };
const LONG_NAME = 'VENKATA SATYANARAYANA SUBRAMANIAM RAMACHANDRAN KRISHNAMOORTHY';
/** Where the values start on a company's first letter. */
export const FIRST_LAYOUT: LetterLayout = {
  name: { x: 0.8, y: 0.45 }, nationality: { x: 0.77, y: 0.48 }, passportNumber: { x: 0.73, y: 0.52 }, dateOfBirth: { x: 0.72, y: 0.55 }, size: 0.0156, left: 0.1,
};

const ROOM = 0.05; // the least space between the left limit and the end of a value
const clamp = (n: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, n)) * 10_000) / 10_000;
const ARROWS: Record<string, [x: number, y: number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Loads through an <img>: the content security policy does not allow fetching a data: URL. */
function useImage(src: string) {
  const [state, setState] = useState<{ image?: HTMLImageElement; failed?: boolean }>({});
  useEffect(() => {
    let current = true;
    const image = new Image();
    image.src = src;
    image.decode().then(() => current && setState({ image }), () => current && setState({ failed: true }));
    return () => { current = false; };
  }, [src]);
  return state;
}

interface Props {
  image: string; layout: LetterLayout;
  /** A new scan: every value must be placed or confirmed again. */
  fresh: boolean; blurry?: boolean;
  onDirty: () => void; onCancel: () => void; onSave: (layout: LetterLayout) => Promise<void>;
}

/** The letter with sample values on it. Drag each into its blank, or move it with the arrow keys. */
export function LetterEditor({ image: src, layout: start, fresh, blurry, onDirty, onCancel, onSave }: Props) {
  const { image, failed } = useImage(src), canvas = useRef<HTMLCanvasElement>(null), pane = useRef<HTMLDivElement>(null), hint = useId();
  const [layout, setLayout] = useState(start), [placed, setPlaced] = useState<LetterField[]>(fresh ? [] : [...LETTER_FIELDS]);
  const [long, setLong] = useState(false), [widths, setWidths] = useState<LetterWidths>();
  const [dirty, setDirty] = useState(fresh), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const grab = useRef<{ key: LetterField; px: number; py: number; x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (g && image) setWidths(drawLetter(g, image, layout, long ? { ...SAMPLE, name: LONG_NAME } : SAMPLE));
  }, [image, layout, long]);

  // Open at the values, not at the top left corner.
  useLayoutEffect(() => {
    const box = pane.current;
    if (!image || !box) return;
    box.scrollTop = box.scrollHeight * start.name.y - box.clientHeight / 3;
    box.scrollLeft = box.scrollWidth * start.name.x - box.clientWidth * 0.9;
  }, [image, start]);

  const edit = (next: (l: LetterLayout) => LetterLayout) => { setLayout(next); setDirty(true); onDirty(); };
  const place = (key: LetterField, on = true) => setPlaced((p) => (on ? [...new Set([...p, key])] : p.filter((k) => k !== key)));
  const move = (key: LetterField, to: (at: { x: number; y: number }) => { x: number; y: number }) => {
    edit((l) => { const { x, y } = to(l[key]); return { ...l, [key]: { x: clamp(x, l.left + ROOM, 1), y: clamp(y, 0, 1) } }; });
    place(key);
  };
  const onPointerDown = (key: LetterField) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { key, px: e.clientX, py: e.clientY, ...layout[key] };
  };
  const onPointerMove = (e: PointerEvent) => {
    const g = grab.current, box = canvas.current?.getBoundingClientRect();
    if (!g || !box || (e.clientX === g.px && e.clientY === g.py)) return;
    move(g.key, () => ({ x: g.x + (e.clientX - g.px) / box.width, y: g.y + (e.clientY - g.py) / box.height }));
  };
  const drop = () => { grab.current = null; };
  const onKeyDown = (key: LetterField) => (e: KeyboardEvent) => {
    const by = ARROWS[e.key];
    if (!by) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.01 : 0.001;
    move(key, ({ x, y }) => ({ x: x + by[0] * step, y: y + by[1] * step }));
  };
  const save = async () => {
    setBusy(true); setError('');
    try { await onSave(layout); } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  if (failed) return <ErrorNote>This letter could not be shown. Replace it with a new scan.</ErrorNote>;
  if (!image) return <Skeleton className="h-96 w-full" />;
  const slider = (label: string, key: 'size' | 'left', min: number, max: number, step: number) => (
    <label className="grid gap-1.5 font-medium">{label}
      <input type="range" min={min} max={max} step={step} value={layout[key]} disabled={busy} className="w-full accent-primary" onChange={(e) => { const value = clamp(Number(e.target.value), min, max); edit((l) => ({ ...l, [key]: value })); }} />
    </label>
  );
  return (
    <>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid min-h-0 gap-5 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div ref={pane} className="max-h-[45dvh] overflow-auto rounded-xl border bg-muted lg:max-h-[66dvh]">
          <div className="relative min-w-[640px]" data-testid="letter">
            <canvas ref={canvas} width={LETTER_WIDTH} height={Math.max(1, Math.round((image.naturalHeight / image.naturalWidth) * LETTER_WIDTH))} role="img" aria-label="The letter with sample details" className="block w-full" />
            <div aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-violet" style={{ left: `${layout.left * 100}%` }} />
            {widths && LETTER_FIELDS.map((key) => (
              <button key={key} type="button" aria-label={`Move ${LABEL[key].toLowerCase()}`} aria-describedby={hint} title={LABEL[key]} disabled={busy}
                onPointerDown={onPointerDown(key)} onPointerMove={onPointerMove} onPointerUp={drop} onPointerCancel={drop} onKeyDown={onKeyDown(key)}
                className={cn('absolute box-content -translate-x-1 -translate-y-1/2 cursor-move! touch-none rounded-sm border-2 px-0.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', placed.includes(key) ? 'border-ok/60 hover:border-ok' : 'border-dashed border-violet bg-violet/10')}
                style={{ left: `${(layout[key].x - widths[key]) * 100}%`, top: `${layout[key].y * 100}%`, width: `${widths[key] * 100}%`, height: `${layout.size * 130}%` }} />
            ))}
          </div>
        </div>
        <div className="grid content-start gap-5">
          <p id={hint} className="text-muted-foreground">Drag each value into its blank. For small steps, click one and use the arrow keys (Shift moves further).</p>
          {blurry && <p className="rounded-xl bg-warn-bg px-3 py-2 text-warn">This scan is small and may look blurred. Use a sharper one if you can.</p>}
          <fieldset className="grid gap-2" disabled={busy}>
            <legend className="mb-2 font-semibold">In the right place</legend>
            {LETTER_FIELDS.map((key) => (
              <label key={key} className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={placed.includes(key)} onChange={(e) => place(key, e.target.checked)} />{LABEL[key]}</label>
            ))}
          </fieldset>
          {slider('Text size', 'size', 0.005, 0.05, 0.0002)}
          <div className="grid gap-1.5">
            {slider('Left limit', 'left', 0, clamp(Math.min(...LETTER_FIELDS.map((k) => layout[k].x)) - ROOM, 0, 1), 0.001)}
            <p className="text-xs text-muted-foreground">The dashed line. A long name gets smaller instead of passing it.</p>
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={long} onChange={(e) => setLong(e.target.checked)} />Try a long name</label>
        </div>
      </div>
      <DialogFooter className="items-center">
        <span role="status" className="flex items-center gap-1.5 text-muted-foreground sm:mr-auto">{placed.length === LETTER_FIELDS.length ? <><Check className="size-4 text-ok" aria-hidden />All four values are placed</> : `${placed.length} of ${LETTER_FIELDS.length} values placed`}</span>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>{dirty ? 'Cancel' : 'Close'}</Button>
        <Button type="button" onClick={save} disabled={busy || !dirty || placed.length < LETTER_FIELDS.length}>{busy ? 'Saving…' : 'Save letter'}</Button>
      </DialogFooter>
    </>
  );
}
