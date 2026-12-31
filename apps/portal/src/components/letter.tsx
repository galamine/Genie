import type { LetterLayout } from '@genie/profile';
import { cn } from 'cn';
import { FileUp } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Chip, Confirm, ErrorNote } from '@/components/bits';
import { FIRST_LAYOUT, LetterEditor } from '@/components/letter-editor';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { api, type Company, useChange, useLetter } from '@/lib/api';
import { date } from '@/lib/format';
import { MAX_PAGES, type Pages, readLetter, type Scan, SHARP_WIDTH } from '@/lib/scan';

const REOPEN = 'Ask operators to close and reopen Genie.';

/** A company's signed sponsor letter: add, look at, move the values, replace, remove. */
export function LetterCard({ company: c }: { company: Company }) {
  const { run, busy } = useChange();
  return (
    <Card className="mb-4">
      <CardHeader><CardTitle className="flex items-center gap-2">Sponsor letter{!c.letterAt && <Chip tone="warn">Letter missing</Chip>}</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <p className="min-w-0 flex-1 basis-80 text-muted-foreground">{c.letterAt
          ? `Last changed ${date(c.letterAt)}. Genie writes each applicant's details on it. Operators who have Genie open get a change after they close and reopen it.`
          : "Genie cannot attach a letter for this company, so its operators must add one in the visa portal by hand. Add the company's signed letter here."}</p>
        <div className="flex flex-wrap gap-2">
          {c.letterAt ? (
            <>
              <LetterDialog company={c} trigger={<Button variant="outline" disabled={busy}>View</Button>} />
              <LetterDialog company={c} replace trigger={<Button variant="outline" disabled={busy}>Replace</Button>} />
              <Confirm trigger={<Button variant="outline" className="text-bad" disabled={busy}>Remove</Button>} title={`Remove the letter of ${c.name}?`} text="Genie keeps no copy. Operators will have to add a letter in the visa portal by hand until you add a new one." action="Remove"
                onConfirm={() => run(() => api(`/api/admin/companies?letter=${c.id}`, 'DELETE'), `Sponsor letter removed. ${REOPEN}`)} />
            </>
          ) : <LetterDialog company={c} replace trigger={<Button disabled={busy}><FileUp />Add letter</Button>} />}
        </div>
      </CardContent>
    </Card>
  );
}

/** Closing with unsaved work asks first. The content is made new each time it opens. */
function LetterDialog({ company, replace = false, trigger }: { company: Company; replace?: boolean; trigger: ReactNode }) {
  const [open, setOpen] = useState(false), [dirty, setDirty] = useState(false), [asking, setAsking] = useState(false);
  const close = () => { setOpen(false); setDirty(false); };
  const askToClose = () => (dirty ? setAsking(true) : close());
  return (
    <>
      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : askToClose())}>
        <DialogTrigger asChild>{trigger}</DialogTrigger>
        <DialogContent className="max-h-[calc(100dvh-1rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{!company.letterAt ? 'Add sponsor letter' : replace ? 'Replace sponsor letter' : 'Sponsor letter'}</DialogTitle>
            <DialogDescription className="break-words">{company.name}. The details shown are made up.</DialogDescription>
          </DialogHeader>
          <LetterWork company={company} replace={replace} onDirty={() => setDirty(true)} onCancel={askToClose} onDone={close} />
        </DialogContent>
      </Dialog>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Close without saving?</AlertDialogTitle><AlertDialogDescription>Your changes to this letter will be lost.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep working</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={close}>Close without saving</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function LetterWork({ company: c, replace, onDirty, onCancel, onDone }: { company: Company; replace: boolean; onDirty: () => void; onCancel: () => void; onDone: () => void }) {
  const saved = useLetter(c.id, c.letterAt !== null), { refresh } = useChange();
  const [scan, setScan] = useState<Scan>();
  const save = (image: string) => async (layout: LetterLayout) => {
    await api('/api/admin/companies', 'PUT', { id: c.id, image, layout });
    onDone();
    await refresh(`Sponsor letter saved. ${REOPEN}`);
  };
  if (saved.error && !saved.data) return <ErrorNote retry={saved.refetch}>{saved.error.message}</ErrorNote>;
  if (c.letterAt && !saved.data) return <Skeleton className="h-96 w-full" />;
  const old = saved.data?.letter;
  // A new scan starts from the old positions: a new copy of the same letter is usually close.
  if (scan) return <LetterEditor fresh image={scan.image} blurry={scan.width < SHARP_WIDTH} layout={old?.layout ?? FIRST_LAYOUT} onDirty={onDirty} onCancel={onCancel} onSave={save(scan.image)} />;
  if (replace || !old) return <LetterFile onScan={(s) => { setScan(s); onDirty(); }} />;
  return <LetterEditor fresh={false} image={old.image} layout={old.layout} onDirty={onDirty} onCancel={onCancel} onSave={save(old.image)} />;
}

/** Choose or drop a file. A PDF with several pages asks which one is the letter. */
function LetterFile({ onScan }: { onScan: (s: Scan) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [over, setOver] = useState(false), [pages, setPages] = useState<Pages>();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => pages?.close(), [pages]);
  const work = async (job: () => Promise<Scan | Pages>) => {
    setBusy(true); setError('');
    try {
      const got = await job();
      if ('image' in got) { if (alive.current) onScan(got); } else if (alive.current) setPages(got); else got.close();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const take = (file?: File) => { if (file && !busy) void work(() => readLetter(file)); };
  if (pages) return (
    <>
      {error && <ErrorNote>{error}</ErrorNote>}
      <p>Which page is the letter?{pages.total > MAX_PAGES && ` Only the first ${MAX_PAGES} of ${pages.total} pages are shown.`}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {pages.thumbs.map((src, i) => (
          <button key={i} type="button" disabled={busy} onClick={() => work(() => pages.open(i + 1))} className="grid gap-2 rounded-xl border p-2 text-center font-semibold outline-none hover:border-violet focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50">
            <img src={src} alt="" className="mx-auto max-h-56 border" />Page {i + 1}
          </button>
        ))}
      </div>
    </>
  );
  return (
    <>
      {error && <ErrorNote>{error}</ErrorNote>}
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
        className={cn('grid cursor-pointer place-items-center gap-2 rounded-2xl border-2 border-dashed p-10 text-center focus-within:ring-[3px] focus-within:ring-ring/50 hover:border-violet', over && 'border-violet bg-violet-bg')}>
        <FileUp className="size-6 text-muted-foreground" aria-hidden />
        <span className="font-semibold">{busy ? 'Opening the file…' : 'Choose the signed letter, or drop it here'}</span>
        <span className="text-muted-foreground">JPG, PNG or PDF, up to 25 MB. Use a clean, straight scan with the four blanks empty.</span>
        <input type="file" accept="image/jpeg,image/png,application/pdf" aria-label="Letter file" className="sr-only" disabled={busy} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
    </>
  );
}
