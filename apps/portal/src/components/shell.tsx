import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { KeyRound, LogOut, type LucideIcon, Menu, RefreshCw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { PasswordDialog } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { signOut, whoAmI } from '@/lib/api';
import { num } from '@/lib/format';

const ITEM = 'flex w-full items-center gap-3 rounded-full px-3 py-2 font-semibold text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4';

function Nav({ pages, onPick }: { pages: Page[]; onPick?: () => void }) {
  return (
    <>
      <nav className="grid gap-1" aria-label="Pages">
        {pages.map(({ to, text, icon: Icon, count }) => (
          <NavLink key={to} to={to} end={to === '/'} onClick={onPick} className={({ isActive }) => cn(ITEM, isActive && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground')}><Icon aria-hidden />{text}{!!count && <span className="ml-auto rounded-full bg-warn-bg px-2 text-xs text-warn">{num(count)}</span>}</NavLink>
        ))}
      </nav>
      <div className="mt-auto grid gap-1 border-t pt-3">
        <div className="truncate px-3 pb-1 text-xs text-muted-foreground">Signed in as {whoAmI()}</div>
        <PasswordDialog trigger={<button type="button" className={ITEM}><KeyRound aria-hidden />Change password</button>} />
        <button type="button" className={ITEM} onClick={signOut}><LogOut aria-hidden />Log out</button>
      </div>
    </>
  );
}

function Refresh() {
  const client = useQueryClient(), busy = useIsFetching() > 0;
  return <Button size="icon-sm" variant="ghost" aria-label="Refresh" title="Refresh" onClick={() => client.invalidateQueries()}><RefreshCw className={cn(busy && 'motion-safe:animate-spin')} /></Button>;
}

const Logo = () => <img src="/genie-wordmark.svg" alt="genie" className="h-8" />;

export interface Page { to: string; text: string; icon: LucideIcon; count?: number }

/** The frame around every page: menu, account and refresh. Used by the admin portal and the companies' portal. */
export function Shell({ pages, banner }: { pages: Page[]; banner?: ReactNode }) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="min-h-dvh lg:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-6 overflow-y-auto border-r bg-card p-4 lg:flex">
        <div className="flex items-center justify-between px-2"><Logo /><Refresh /></div>
        <Nav pages={pages} />
      </aside>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-card px-4 py-2.5 lg:hidden">
        <Logo />
        <div className="flex gap-1">
          <Refresh />
          <Sheet open={menu} onOpenChange={setMenu}>
            <SheetTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="Menu"><Menu /></Button></SheetTrigger>
            <SheetContent className="w-64 gap-4 p-4">
              <SheetHeader className="p-2"><SheetTitle>Menu</SheetTitle><SheetDescription className="sr-only">Pages and account</SheetDescription></SheetHeader>
              <Nav pages={pages} onPick={() => setMenu(false)} />
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 sm:p-6">{banner}<Outlet /></main>
    </div>
  );
}
