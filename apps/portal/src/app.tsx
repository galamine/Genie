import { Building2, History, LayoutDashboard, ScrollText, Ticket, Users } from 'lucide-react';
import { createHashRouter, Link, RouterProvider } from 'react-router';
import { type Page, Shell } from '@/components/shell';
import { Activity } from '@/pages/activity';
import { Audit } from '@/pages/audit';
import { Companies } from '@/pages/companies';
import { CompanyPage } from '@/pages/company';
import { Dashboard } from '@/pages/dashboard';
import { Invites } from '@/pages/invites';
import { People } from '@/pages/people';

const PAGES: Page[] = [
  { to: '/', text: 'Dashboard', icon: LayoutDashboard }, { to: '/companies', text: 'Companies', icon: Building2, group: 'Manage' }, { to: '/people', text: 'People', icon: Users, group: 'Manage' },
  { to: '/invites', text: 'Invite codes', icon: Ticket, group: 'Manage' }, { to: '/activity', text: 'Activity', icon: History, group: 'Logs' }, { to: '/audit', text: 'Audit log', icon: ScrollText, group: 'Logs' },
];

const NotFound = () => <p className="p-6">This page does not exist. <Link className="font-semibold text-violet-text underline" to="/">Go to the dashboard</Link></p>;

// Addresses after "#", so the server only ever has to serve one page.
const router = createHashRouter([{
  element: <Shell pages={PAGES} />,
  children: [
    { path: '/', element: <Dashboard /> }, { path: '/companies', element: <Companies /> }, { path: '/companies/:id', element: <CompanyPage /> },
    { path: '/people', element: <People /> }, { path: '/invites', element: <Invites /> }, { path: '/activity', element: <Activity /> },
    { path: '/audit', element: <Audit /> }, { path: '*', element: <NotFound /> },
  ],
}]);
export default function App() { return <RouterProvider router={router} />; }
