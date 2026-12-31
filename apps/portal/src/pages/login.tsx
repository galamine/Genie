import { useEffect, useState } from 'react';
import { ErrorNote } from '@/components/bits';
import { useSubmit } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, signIn } from '@/lib/api';

const Field = ({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<'input'>) =>
  <div className="grid gap-2"><Label htmlFor={id}>{label}</Label><Input id={id} name={id} required {...props} /></div>;

function SignIn({ email, notice, onForgot }: { email: string; notice: string; onForgot: () => void }) {
  const { error, busy, onSubmit } = useSubmit((form) => signIn(String(form.get('email')), String(form.get('password'))));
  return (
    <>
      <h1 className="mt-4">Sign in to Genie</h1>
      <p className="mt-1 mb-5 text-muted-foreground">For visa companies and Galamane staff</p>
      {error ? <div className="mb-4"><ErrorNote>{error}</ErrorNote></div> : notice && <p role="status" className="mb-4 rounded-xl bg-ok-bg px-4 py-3 text-ok">{notice}</p>}
      <form className="grid gap-4" onSubmit={onSubmit}>
        <Field id="email" label="Email" type="email" autoComplete="username" defaultValue={email} />
        <Field id="password" label="Password" type="password" autoComplete="current-password" />
        <Button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        <Button type="button" variant="link" onClick={onForgot}>Forgot password?</Button>
      </form>
    </>
  );
}

function Reset({ onDone, onBack }: { onDone: (email: string) => void; onBack: () => void }) {
  const { error, busy, onSubmit } = useSubmit(async (form) => {
    if (form.get('next') !== form.get('again')) throw new Error('The new passwords do not match.');
    onDone((await api<{ email: string }>('/api/auth/password', 'POST', { code: form.get('code'), next: form.get('next') })).email);
  });
  return (
    <>
      <h1 className="mt-4">Choose a new password</h1>
      <p className="mt-1 mb-5 text-muted-foreground">Ask your company admin or Galamane for a reset code.</p>
      {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
      <form className="grid gap-4" onSubmit={onSubmit}>
        <Field id="code" label="Reset code" placeholder="XXXX-XXXX-XXXX" autoComplete="off" maxLength={20} className="font-mono uppercase" />
        <Field id="next" label="New password (at least 10 characters)" type="password" autoComplete="new-password" maxLength={72} />
        <Field id="again" label="New password again" type="password" autoComplete="new-password" maxLength={72} />
        <Button disabled={busy}>{busy ? 'Saving…' : 'Save password'}</Button>
        <Button type="button" variant="link" onClick={onBack}>Back to sign in</Button>
      </form>
    </>
  );
}

export function Login() {
  const [reset, setReset] = useState(false), [email, setEmail] = useState('');
  useEffect(() => { document.title = 'Genie'; }, []);
  return (
    <main className="grid min-h-dvh bg-card lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-violet-bg p-12 lg:flex">
        <img src="/genie-wordmark.svg" alt="" className="h-12 self-start" />
        <p className="max-w-md text-4xl leading-tight font-semibold tracking-tight">Read a passport once. Fill the visa form in seconds.</p>
        <p className="text-violet-text">By Galamane</p>
      </div>
      <div className="m-auto w-full max-w-sm p-6">
        <img src="/genie-wordmark.svg" alt="genie" className="h-11 lg:hidden" />
        {reset ? <Reset onBack={() => setReset(false)} onDone={(who) => { setEmail(who); setReset(false); }} />
          : <SignIn email={email} notice={email && 'Password changed. Sign in with the new one.'} onForgot={() => setReset(true)} />}
      </div>
    </main>
  );
}
