import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { ErrorNote, Pick } from '@/components/bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, setToken, useCompanies } from '@/lib/api';
import { date, plural } from '@/lib/format';

/** Sends a form once, and keeps its error next to it. */
export function useSubmit(work: (form: FormData) => Promise<void>) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try { await work(form); } catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  return { error, busy, onSubmit };
}

/** The content is made new each time it opens, so an old code or password never shows again. */
const Popup = ({ trigger, children }: { trigger: ReactNode; children: ReactNode }) =>
  <Dialog><DialogTrigger asChild>{trigger}</DialogTrigger><DialogContent>{children}</DialogContent></Dialog>;

/** A code that is shown once, with a copy button. */
export function CodeShown({ title, text, code }: { title: string; text: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{text}</DialogDescription></DialogHeader>
      <div data-testid="code" className="rounded-xl bg-muted p-4 text-center font-mono text-2xl font-bold tracking-wide select-all">{code}</div>
      <DialogFooter>
        <DialogClose asChild><Button variant="outline">Done</Button></DialogClose>
        <Button onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy code'}</Button>
      </DialogFooter>
    </>
  );
}

/** Makes a password reset code for one person. `make` calls the admin's or the company's endpoint. */
export const ResetDialog = ({ trigger, who, make }: { trigger: ReactNode; who: string; make: () => Promise<{ code: string }> }) => <Popup trigger={trigger}><ResetForm who={who} make={make} /></Popup>;
function ResetForm({ who, make }: { who: string; make: () => Promise<{ code: string }> }) {
  const [code, setCode] = useState('');
  const { error, busy, onSubmit } = useSubmit(async () => setCode((await make()).code));
  if (code) return <CodeShown title="Password reset code" text={`For ${who}. Shown only once. It works once, for 24 hours. On the sign-in screen they choose "Forgot password?".`} code={code} />;
  return (
    <form className="grid gap-4" onSubmit={onSubmit}>
      <DialogHeader><DialogTitle>Reset the password of {who}?</DialogTitle><DialogDescription>You get a code to pass on. Their current password works until they use it. An earlier reset code stops working.</DialogDescription></DialogHeader>
      {error && <ErrorNote>{error}</ErrorNote>}
      <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose><Button disabled={busy}>Create reset code</Button></DialogFooter>
    </form>
  );
}

export const InviteDialog = ({ trigger, orgId = '' }: { trigger: ReactNode; orgId?: string }) => <Popup trigger={trigger}><InviteForm orgId={orgId} /></Popup>;
export const PasswordDialog = ({ trigger }: { trigger: ReactNode }) => <Popup trigger={trigger}><PasswordForm /></Popup>;

function InviteForm({ orgId }: { orgId: string }) {
  const client = useQueryClient();
  const companies = useCompanies().data ?? [];
  const [company, setCompany] = useState(orgId), [made, setMade] = useState<{ code: string; expiresAt: string; uses: number }>();
  const { error, busy, onSubmit } = useSubmit(async (form) => {
    const uses = Number(form.get('uses'));
    setMade({ ...(await api<{ code: string; expiresAt: string }>('/api/admin/invites', 'POST', { orgId: company || null, maxUses: uses })), uses });
    void client.invalidateQueries();
  });
  if (made) return <CodeShown title="Invite code" text={`Shown only once. Works until ${date(made.expiresAt)}, for ${plural(made.uses, 'person', 'people')}.`} code={made.code} />;
  return (
    <form className="grid gap-4" onSubmit={onSubmit}>
      <DialogHeader><DialogTitle>New invite code</DialogTitle><DialogDescription>For a new company, the first person fills in the company profile and becomes its admin. Everyone else joins as an operator.</DialogDescription></DialogHeader>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid gap-2">
        <Label>For</Label>
        <Pick label="For" className="w-full max-w-none" value={company} onChange={setCompany} options={[['', 'A new company'], ...companies.filter((c) => c.active).map((c) => [c.id, c.name] as const)]} />
      </div>
      <div className="grid gap-2"><Label htmlFor="uses">How many people can use it</Label><Input id="uses" name="uses" type="number" min={1} max={100} defaultValue={5} required /></div>
      <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose><Button disabled={busy}>Create code</Button></DialogFooter>
    </form>
  );
}

function PasswordForm() {
  const [done, setDone] = useState(false);
  const { error, busy, onSubmit } = useSubmit(async (form) => {
    if (form.get('next') !== form.get('again')) throw new Error('The new passwords do not match.');
    setToken((await api<{ token: string }>('/api/auth/password', 'POST', { current: form.get('current'), next: form.get('next') })).token);
    setDone(true);
  });
  if (done) return (
    <>
      <DialogHeader><DialogTitle>Password changed</DialogTitle><DialogDescription>Every other device is signed out, including the extension.</DialogDescription></DialogHeader>
      <DialogFooter><DialogClose asChild><Button>Done</Button></DialogClose></DialogFooter>
    </>
  );
  const field = (name: string, label: string, autoComplete: string) => (
    <div className="grid gap-2"><Label htmlFor={name}>{label}</Label><Input id={name} name={name} type="password" autoComplete={autoComplete} maxLength={72} required /></div>
  );
  return (
    <form className="grid gap-4" onSubmit={onSubmit}>
      <DialogHeader><DialogTitle>Change password</DialogTitle><DialogDescription>This signs out all your other devices.</DialogDescription></DialogHeader>
      {error && <ErrorNote>{error}</ErrorNote>}
      {field('current', 'Current password', 'current-password')}
      {field('next', 'New password (at least 10 characters)', 'new-password')}
      {field('again', 'New password again', 'new-password')}
      <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose><Button disabled={busy}>Change password</Button></DialogFooter>
    </form>
  );
}
