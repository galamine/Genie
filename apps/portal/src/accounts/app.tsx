import { BarChart3, BookUser, FileText, Landmark, Users } from 'lucide-react';
import { createHashRouter, Link, Navigate, RouterProvider } from 'react-router';
import { Agencies } from '@/accounts/agencies';
import { useAgencies, useHasLetter, useSettings } from '@/accounts/data';
import { SettingsForm } from '@/accounts/forms';
import { Passports } from '@/accounts/passports';
import { Reports } from '@/accounts/reports';
import { Staff } from '@/accounts/staff';
import { StatementPage } from '@/accounts/statement';
import { ErrorNote, PageBody, PageHead } from '@/components/bits';
import { LetterBanner } from '@/components/letter-banner';
import { Shell } from '@/components/shell';
import { Skeleton } from '@/components/ui/skeleton';
import { hasAccounts, isCompanyAdmin } from '@/lib/api';

function CompanyShell() {
  const on = hasAccounts(), { data } = useAgencies(on);
  const hasLetter = useHasLetter().data;
  return <Shell banner={hasLetter === false && <LetterBanner />} pages={[
    ...(on ? [{ to: '/', text: 'Agencies', icon: Landmark }, { to: '/passports', text: 'Passport log', icon: BookUser, count: data?.unbilled }, { to: '/reports', text: 'Reports', icon: BarChart3 }] : []),
    ...(isCompanyAdmin() ? [{ to: '/staff', text: 'Staff', icon: Users, group: 'Company' }] : []),
    ...(on && isCompanyAdmin() ? [{ to: '/settings', text: 'Statement details', icon: FileText, group: 'Company' }] : []),
  ]} />;
}

function Settings() {
  const { data, error, refetch } = useSettings();
  return (
    <>
      <PageHead title="Statement details" sub="Shown on every statement, with your company name, phone and email. Change those in the extension, under Settings." />
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {data ? <SettingsForm header={data} /> : !error && <Skeleton className="h-80 max-w-xl rounded-2xl" />}
      </PageBody>
    </>
  );
}

/** Without agency accounts, a company admin still manages staff here. */
const Home = () => (hasAccounts() ? <Agencies /> : <Navigate to="/staff" replace />);
const NotFound = () => <p className="p-6">This page does not exist. <Link className="font-semibold text-violet-text underline" to="/">Go to the first page</Link></p>;

const router = createHashRouter([{
  element: <CompanyShell />,
  children: [
    { path: '/', element: <Home /> }, { path: '/agencies/:id', element: <StatementPage /> }, { path: '/passports', element: <Passports /> },
    { path: '/reports', element: <Reports /> }, { path: '/staff', element: <Staff /> },
    { path: '/settings', element: <Settings /> }, { path: '*', element: <NotFound /> },
  ],
}]);
/** What a company's own people see. Galamane staff get the admin portal (src/app.tsx) instead. */
export default function App() { return <RouterProvider router={router} />; }
