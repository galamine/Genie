import { type FormEvent, useEffect, useState } from 'react';
import { ErrorNote } from '@/components/bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { signIn } from '@/lib/api';

export function Login() {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Genie'; }, []);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try { await signIn(String(form.get('email')), String(form.get('password'))); } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6">
        <img src="/genie-wordmark.svg" alt="genie" className="h-11" />
        <h1 className="mt-4">Sign in to Genie</h1>
        <p className="mt-1 mb-5 text-muted-foreground">For visa companies and Galamane staff</p>
        {error && <ErrorNote>{error}</ErrorNote>}
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-2"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="username" required /></div>
          <div className="grid gap-2"><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" autoComplete="current-password" required /></div>
          <Button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        </form>
      </div>
    </main>
  );
}
