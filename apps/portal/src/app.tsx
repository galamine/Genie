import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { Building2, History, KeyRound, LayoutDashboard, LogOut, Menu, RefreshCw, ScrollText, Ticket, Users } from 'lucide-react';
import { useState } from 'react';
import { createHashRouter, Link, NavLink, Outlet, RouterProvider } from 'react-router';
import { PasswordDialog } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { signOut, whoAmI } from '@/lib/api';
import { Activity } from '@/pages/activity';
import { Audit } from '@/pages/audit';
import { Companies } from '@/pages/companies';
import { CompanyPage } from '@/pages/company';
import { Dashboard } from '@/pages/dashboard';
import { Invites } from '@/pages/invites';
import { People } from '@/pages/people';

const PAGES = [
  ['/', 'Dashboard', LayoutDashboard], ['/companies', 'Companies', Building2], ['/people', 'People', Users],
  ['/invites', 'Invite codes', Ticket], ['/activity', 'Activity', History], ['/audit', 'Audit log', ScrollText],
] as const;
const ITEM = 'flex w-full items-center gap-3 rounded-full px-3 py-2 font-semibold text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4';

function Nav({ onPick }: { onPick?: () => void }) {
  return (
    <>
      <nav className="grid gap-1" aria-label="Pages">
        {PAGES.map(([to, text, Icon]) => (
          <NavLink key={to} to={to} end={to === '/'} onClick={onPick} className={({ isActive }) => cn(ITEM, isActive && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground')}><Icon aria-hidden />{text}</NavLink>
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

function Shell() {
  const [menu, setMenu] = useState(false);
  return (
    <div className="min-h-dvh lg:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-6 overflow-y-auto border-r bg-card p-4 lg:flex">
        <div className="flex items-center justify-between px-2"><Logo /><Refresh /></div>
        <Nav />
      </aside>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-card px-4 py-2.5 lg:hidden">
        <Logo />
        <div className="flex gap-1">
          <Refresh />
          <Sheet open={menu} onOpenChange={setMenu}>
            <SheetTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="Menu"><Menu /></Button></SheetTrigger>
            <SheetContent className="w-64 gap-4 p-4">
              <SheetHeader className="p-2"><SheetTitle>Menu</SheetTitle><SheetDescription className="sr-only">Pages and account</SheetDescription></SheetHeader>
              <Nav onPick={() => setMenu(false)} />
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 sm:p-6"><Outlet /></main>
    </div>
  );
}

const NotFound = () => <p>This page does not exist. <Link className="font-semibold text-violet-text underline" to="/">Go to the dashboard</Link></p>;

// Addresses after "#", so the server only ever has to serve one page.
const router = createHashRouter([{
  element: <Shell />,
  children: [
    { path: '/', element: <Dashboard /> }, { path: '/companies', element: <Companies /> }, { path: '/companies/:id', element: <CompanyPage /> },
    { path: '/people', element: <People /> }, { path: '/invites', element: <Invites /> }, { path: '/activity', element: <Activity /> },
    { path: '/audit', element: <Audit /> }, { path: '*', element: <NotFound /> },
  ],
}]);
export default function App() { return <RouterProvider router={router} />; }
