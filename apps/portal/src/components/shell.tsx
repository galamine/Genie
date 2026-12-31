import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { KeyRound, LogOut, type LucideIcon, Menu, RefreshCw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { PasswordDialog } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { myCompany, signOut, whoAmI } from '@/lib/api';
import { num } from '@/lib/format';

const ITEM = 'flex w-full items-center gap-3 rounded-lg px-3 py-2 font-semibold text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4';

/** The next person to sign in here starts at the first page. A session that ends by itself keeps the page. */
const logOut = () => { location.hash = '/'; signOut(); };

function Nav({ pages, onPick }: { pages: Page[]; onPick?: () => void }) {
  const groups = [...new Set(pages.map((p) => p.group))];
  const name = whoAmI(), org = myCompany();
  return (
    <>
      <nav className="grid gap-5" aria-label="Pages">
        {groups.map((group) => (
          <div key={group ?? ''} className="grid gap-0.5">
            {group && <div className="px-3 pb-1 text-xs text-muted-foreground">{group}</div>}
            {pages.filter((p) => p.group === group).map(({ to, text, icon: Icon, count }) => (
              <NavLink key={to} to={to} end={to === '/'} onClick={onPick} className={({ isActive }) => cn(ITEM, isActive && 'bg-card text-foreground shadow-xs hover:bg-card [&_svg]:text-violet')}><Icon aria-hidden />{text}{!!count && <span className="ml-auto rounded-full bg-warn-bg px-2 text-xs text-warn">{num(count)}</span>}</NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="mt-auto flex items-center gap-1 border-t border-input pt-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-violet-bg text-xs font-bold text-violet-text uppercase" aria-hidden>{name.slice(0, 1)}</span>
        <div className="min-w-0 flex-1 px-1.5"><div className="truncate font-semibold" title={name}>{name}</div>{org && <div className="truncate text-xs text-muted-foreground" title={org}>{org}</div>}</div>
        <PasswordDialog trigger={<Button size="icon-sm" variant="ghost" aria-label="Change password" title="Change password"><KeyRound /></Button>} />
        <Button size="icon-sm" variant="ghost" aria-label="Log out" title="Log out" onClick={logOut}><LogOut /></Button>
      </div>
    </>
  );
}

function Refresh() {
  const client = useQueryClient(), busy = useIsFetching() > 0;
  return <Button size="icon-sm" variant="ghost" aria-label="Refresh" title="Refresh" onClick={() => client.invalidateQueries()}><RefreshCw className={cn(busy && 'motion-safe:animate-spin')} /></Button>;
}

const Logo = () => <img src="/genie-wordmark.svg" alt="genie" className="h-8" />;

export interface Page { to: string; text: string; icon: LucideIcon; count?: number; group?: string }

/** The frame around every page: menu, account and refresh. Used by the admin portal and the companies' portal. */
export function Shell({ pages, banner }: { pages: Page[]; banner?: ReactNode }) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="min-h-dvh lg:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-6 overflow-y-auto p-4 lg:flex">
        <div className="flex items-center justify-between px-2"><Logo /><Refresh /></div>
        <Nav pages={pages} />
      </aside>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-card px-4 py-2.5 lg:hidden">
        <Logo />
        <div className="flex gap-1">
          <Refresh />
          <Sheet open={menu} onOpenChange={setMenu}>
            <SheetTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="Menu"><Menu /></Button></SheetTrigger>
            <SheetContent className="w-64 gap-4 bg-page p-4">
              <SheetHeader className="p-2"><SheetTitle>Menu</SheetTitle><SheetDescription className="sr-only">Pages and account</SheetDescription></SheetHeader>
              <Nav pages={pages} onPick={() => setMenu(false)} />
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <main className="min-h-dvh bg-card lg:py-2 lg:pr-2 lg:[background:none]">
        <div className="min-h-[calc(100dvh-1rem)] overflow-hidden bg-card lg:rounded-2xl lg:border"><div className="mx-auto max-w-[90rem]">{banner}<Outlet /></div></div>
      </main>
    </div>
  );
}
