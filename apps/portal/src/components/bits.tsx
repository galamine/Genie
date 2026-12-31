import { cn } from 'cn';
import { AlertTriangle, Search } from 'lucide-react';
import { type ComponentProps, type ReactNode, useEffect } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { type Company, type Days, type Invite, isStaff } from '@/lib/api';

export function PageHead({ title, sub, back, children }: { title: string; sub?: ReactNode; back?: ReactNode; children?: ReactNode }) {
  useEffect(() => { document.title = `${title} · ${isStaff() ? 'Genie admin' : 'Genie'}`; }, [title]);
  return (
    <div className="mb-5">
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h1 className="break-words">{title}</h1>
          {sub && <div className="mt-1 text-muted-foreground">{sub}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </div>
  );
}

const TONES = { ok: 'bg-ok-bg text-ok', warn: 'bg-warn-bg text-warn', bad: 'bg-bad-bg text-bad', info: 'bg-violet-bg text-violet-text', off: 'bg-secondary text-muted-foreground' };
export type Tone = keyof typeof TONES;
export const Chip = ({ tone = 'off', children }: { tone?: Tone; children: ReactNode }) =>
  <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', TONES[tone])}>{children}</span>;

type CompanyStatus = 'Off' | 'Limit reached' | 'Near limit' | 'Active';
export const companyStatus = (c: Company): CompanyStatus => {
  if (!c.active) return 'Off';
  if (c.monthlyCap === null || c.readsThisMonth < c.monthlyCap * 0.8) return 'Active';
  return c.readsThisMonth >= c.monthlyCap ? 'Limit reached' : 'Near limit';
};
const COMPANY_TONE: Record<CompanyStatus, Tone> = { Off: 'off', 'Limit reached': 'bad', 'Near limit': 'warn', Active: 'ok' };
export const CompanyChip = ({ company }: { company: Company }) => <Chip tone={COMPANY_TONE[companyStatus(company)]}>{companyStatus(company)}</Chip>;

type InviteStatus = 'Active' | 'Used up' | 'Expired' | 'Cancelled';
export const inviteStatus = (i: Invite): InviteStatus =>
  i.revokedAt ? 'Cancelled' : i.uses >= i.maxUses ? 'Used up' : new Date(i.expiresAt) < new Date() ? 'Expired' : 'Active';

export const ErrorNote = ({ children, retry }: { children: ReactNode; retry?: () => void }) => (
  <div role="alert" className="mb-4 flex items-center gap-3 rounded-xl bg-bad-bg px-4 py-3 text-bad">
    <AlertTriangle className="size-4 shrink-0" aria-hidden /><span className="flex-1">{children}</span>
    {retry && <Button size="sm" variant="outline" className="text-foreground" onClick={() => retry()}>Try again</Button>}
  </div>
);

export const SearchBox = (props: ComponentProps<'input'>) => (
  <div className="relative w-full sm:w-72">
    <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
    <Input type="search" className="bg-card pl-9" {...props} />
  </div>
);

/** A dropdown. An empty value stands for the "everything" option, because the library does not allow empty values. */
export function Pick({ label, value, onChange, options, className }: { label: string; value: string; onChange: (v: string) => void; options: (readonly [value: string, text: string])[]; className?: string }) {
  return (
    <Select value={value || 'all'} onValueChange={(v) => onChange(v === 'all' ? '' : v)}>
      <SelectTrigger aria-label={label} className={cn('max-w-60 bg-card', className)}><SelectValue /></SelectTrigger>
      <SelectContent position="popper">{options.map(([v, text]) => <SelectItem key={v} value={v || 'all'}>{text}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** A dropdown for forms: sent with the form, and checked by the browser. */
export const FormSelect = ({ className, ...props }: ComponentProps<'select'>) => (
  <select className={cn('h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50', className)} {...props} />
);

export function PeriodSwitch({ value, onChange }: { value: Days; onChange: (d: Days) => void }) {
  return (
    <div role="group" aria-label="Period" className="flex rounded-full bg-secondary p-1">
      {([7, 30, 90] as const).map((d) => (
        <button key={d} type="button" aria-pressed={d === value} onClick={() => onChange(d)}
          className={cn('rounded-full px-3 py-1 text-xs font-semibold text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', d === value && 'bg-card text-foreground shadow-xs')}>{d} days</button>
      ))}
    </div>
  );
}

export function Confirm({ trigger, title, text, action, safe, onConfirm }: { trigger: ReactNode; title: string; text: string; action: string; safe?: boolean; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle className="min-w-0 break-words">{title}</AlertDialogTitle><AlertDialogDescription>{text}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction variant={safe ? 'default' : 'destructive'} onClick={onConfirm}>{action}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
