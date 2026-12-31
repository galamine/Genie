import { localDay } from '@genie/profile';
import { cn } from 'cn';
import { CalendarDays, Check, ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { num } from '@/lib/format';

const PILL = 'h-9 gap-1.5 rounded-lg border border-input bg-card px-3 text-sm shadow-xs';
const PICKED = 'border-violet/40 bg-violet-bg text-violet-text hover:bg-violet-bg hover:text-violet-text';

export interface FilterBarProps {
  /** Quick views of the list, for its most used filter. */
  views?: { label: string; value: string; onChange: (v: string) => void; options: (readonly [value: string, text: string, count?: number])[] };
  search?: { label: string; placeholder: string; value: string; onChange: (v: string) => void; maxLength?: number };
  /** Facet and DateRange. On a phone they are behind a "Filters" button. */
  children?: ReactNode;
  /** How many of the children are in use. */
  used?: number;
  /** Given only while something is filtered. */
  onClear?: () => void;
  /** Such as "12 companies". */
  count?: string;
  actions?: ReactNode;
}

/** The one filter bar of the portal. It sits on top of the table it filters, inside the same frame. */
export function FilterBar({ views, search, children, used = 0, onClear, count, actions }: FilterBarProps) {
  const [open, setOpen] = useState(false), oneRow = !!views && !search && !children && !actions && !onClear;
  const total = count && <span role="status" className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{count}</span>;
  return (
    <div className="border-b">
      {views && (
        <div role="group" aria-label={views.label} className={cn('flex items-center gap-1 overflow-x-auto px-3 pt-3', oneRow && 'pb-3')}>
          {views.options.map(([v, text, n]) => {
            const on = v === views.value;
            return (
              <button key={v} type="button" aria-pressed={on} onClick={() => views.onChange(v)}
                className={cn('flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset', on && 'bg-secondary text-foreground hover:bg-secondary')}>
                {text}{n !== undefined && <span className={cn('text-xs font-normal tabular-nums', on ? 'text-foreground' : 'text-muted-foreground')}>{num(n)}</span>}
              </button>
            );
          })}
          {oneRow && <span className="ml-auto pl-2">{total}</span>}
        </div>
      )}
      {!oneRow && (
        <div className="flex flex-wrap items-center gap-2 p-3">
          {search && (
            <div className="relative min-w-40 flex-1 sm:max-w-72">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
              <Input type="search" className="rounded-lg pl-9" aria-label={search.label} placeholder={search.placeholder} maxLength={search.maxLength} value={search.value} onChange={(e) => search.onChange(e.target.value)} />
            </div>
          )}
          {children && <Button variant="outline" className={cn(PILL, 'sm:hidden', used && PICKED)} aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal />Filters{!!used && ` (${used})`}</Button>}
          {children && <div className={cn('flex flex-wrap items-center gap-2 max-sm:order-last max-sm:w-full', !open && 'max-sm:hidden')}>{children}</div>}
          {onClear && <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={onClear}><X />Clear filters</Button>}
          <div className="ml-auto flex items-center gap-2">
            {total}
            {actions}
          </div>
        </div>
      )}
    </div>
  );
}

/** One filter as a dropdown that always says what it filters. The option '' means everything. */
export function Facet({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: (readonly [value: string, text: string])[] }) {
  return (
    <Select value={value || 'all'} onValueChange={(v) => onChange(v === 'all' ? '' : v)}>
      <SelectTrigger aria-label={label} className={cn(PILL, 'max-w-64', value && PICKED)}><span className={cn('font-normal', !value && 'text-muted-foreground')}>{label}:</span><span className="min-w-0 truncate font-semibold"><SelectValue /></span></SelectTrigger>
      <SelectContent position="popper">{options.map(([v, text]) => <SelectItem key={v} value={v || 'all'}>{text}</SelectItem>)}</SelectContent>
    </Select>
  );
}

const short = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Ready-made periods, as local days. */
export function periods(today = new Date()): [name: string, from: string, to: string][] {
  const y = today.getFullYear(), m = today.getMonth(), d = today.getDate(), day = (...at: [number, number, number]) => localDay(new Date(...at));
  return [
    ['Today', day(y, m, d), day(y, m, d)], ['Last 7 days', day(y, m, d - 6), day(y, m, d)], ['Last 30 days', day(y, m, d - 29), day(y, m, d)],
    ['This month', day(y, m, 1), day(y, m, d)], ['Last month', day(y, m - 1, 1), day(y, m, 0)],
  ];
}

/** A filter that is on or off. */
export const Toggle = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <Button variant="outline" className={cn(PILL, on && PICKED)} aria-pressed={on} onClick={() => onChange(!on)}>{on && <Check />}{label}</Button>
);

/** Keeps what is being typed to itself: the address follows a moment later, and half a year is not a date yet. */
export function DateInput({ value, onChange, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & { value: string; onChange: (day: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return <Input {...props} type="date" value={text} onBlur={() => setText(value)} onChange={(e) => { const day = e.target.value; setText(day); if (!day || day >= '2000') onChange(day); }} />;
}

/** From and to in one place, with ready-made periods. Either end can stay open. */
export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const [open, setOpen] = useState(false), ready = periods(), named = ready.find(([, f, t]) => f === from && t === to)?.[0];
  const text = named ?? (from && to ? (from === to ? short(from) : `${short(from)} – ${short(to)}`) : from ? `From ${short(from)}` : to ? `Until ${short(to)}` : 'All dates');
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" className={cn(PILL, (from || to) && PICKED)} aria-label={`Dates: ${text}`}><CalendarDays className="opacity-60" /><span className="font-semibold">{text}</span><ChevronDown className="opacity-50" /></Button></PopoverTrigger>
      <PopoverContent aria-label="Dates">
        <div className="grid grid-cols-2 gap-1.5">
          {([['All dates', '', ''], ...ready] as const).map(([name, f, t]) => (
            <Button key={name} size="sm" variant="outline" aria-pressed={f === from && t === to} className={cn('justify-start rounded-lg', f === from && t === to && PICKED)} onClick={() => { onChange(f, t); setOpen(false); }}>{name}</Button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 border-t pt-3">
          <div className="grid gap-1.5"><Label htmlFor="range-from">From</Label><DateInput id="range-from" className="px-2" value={from} max={to || undefined} onChange={(day) => onChange(day, to)} /></div>
          <div className="grid gap-1.5"><Label htmlFor="range-to">To</Label><DateInput id="range-to" className="px-2" value={to} min={from || undefined} onChange={(day) => onChange(from, day)} /></div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
