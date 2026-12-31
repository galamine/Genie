import { BookUser, FileText, Landmark } from 'lucide-react';
import { createHashRouter, Link, RouterProvider } from 'react-router';
import { Agencies } from '@/accounts/agencies';
import { useAgencies, useHasLetter, useSettings } from '@/accounts/data';
import { SettingsForm } from '@/accounts/forms';
import { Passports } from '@/accounts/passports';
import { StatementPage } from '@/accounts/statement';
import { ErrorNote, PageHead } from '@/components/bits';
import { LetterBanner } from '@/components/letter-banner';
import { Shell } from '@/components/shell';
import { Skeleton } from '@/components/ui/skeleton';
import { isCompanyAdmin } from '@/lib/api';

function CompanyShell() {
  const { data } = useAgencies();
  const hasLetter = useHasLetter().data;
  return <Shell banner={hasLetter === false && <LetterBanner />} pages={[
    { to: '/', text: 'Agencies', icon: Landmark }, { to: '/passports', text: 'Passport log', icon: BookUser, count: data?.unbilled },
    ...(isCompanyAdmin() ? [{ to: '/settings', text: 'Statement details', icon: FileText }] : []),
  ]} />;
}

function Settings() {
  const { data, error, refetch } = useSettings();
  return (
    <>
      <PageHead title="Statement details" sub="Shown on every statement, with your company name, phone and email. Change those in the extension, under Settings." />
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      {data ? <SettingsForm header={data} /> : !error && <Skeleton className="h-80 max-w-xl rounded-2xl" />}
    </>
  );
}

const NotFound = () => <p>This page does not exist. <Link className="font-semibold text-violet-text underline" to="/">Go to your agencies</Link></p>;

const router = createHashRouter([{
  element: <CompanyShell />,
  children: [
    { path: '/', element: <Agencies /> }, { path: '/agencies/:id', element: <StatementPage /> }, { path: '/passports', element: <Passports /> },
    { path: '/settings', element: <Settings /> }, { path: '*', element: <NotFound /> },
  ],
}]);
/** What a company's own people see. Galamane staff get the admin portal (src/app.tsx) instead. */
export default function App() { return <RouterProvider router={router} />; }
