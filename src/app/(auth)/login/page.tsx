'use client';

// ── REDESIGN: two-step login ─────────────────────────────────────────────────
// Step 1: email + password (previewLogin verifies without creating a session).
// Step 2: authenticator code — shown ONLY when the account has 2FA enabled.
// (The original revealed the 2FA field as soon as any password character was
// typed, and showed one vague error for wrong password / wrong code /
// suspended account alike.) Also: respects ?callbackUrl= (set by middleware
// for deep links), refuses external URLs, navigates with the client router
// (no window.location full reload), and flags Caps Lock.
import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { signIn } from 'next-auth/react';
import Link from 'next/link';
import { AlertCircle, Eye, EyeOff, ShieldCheck, ArrowLeft } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { previewLogin } from '@/actions/login-preview';

function safeCallbackUrl(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = safeCallbackUrl(searchParams.get('callbackUrl'));

  const [step, setStep] = useState<'credentials' | 'totp'>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [step1Token, setStep1Token] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [attempts, setAttempts] = useState(0);

  async function finishSignIn(extra: { totpCode?: string }) {
    const result = await signIn('credentials', {
      email: email.trim().toLowerCase(),
      password,
      step1Token,
      totpCode: extra.totpCode ?? '',
      redirect: false,
    });
    if (result?.error) return false;
    router.push(callbackUrl);
    router.refresh();
    return true;
  }

  async function onCredentials(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const preview = await previewLogin({ email: email.trim(), password });
      if (preview.status === 'invalid') {
        setAttempts((n) => n + 1);
        setError(attempts >= 1 ? 'Invalid email or password. Check Caps Lock and try again.' : 'Invalid email or password.');
        return;
      }
      if (preview.status === 'suspended') {
        setError('This account is suspended. Please contact your administrator.');
        return;
      }
      if (preview.status === 'rate-limited') {
        setError('Too many attempts for this email. Please wait a few minutes and try again.');
        return;
      }
      setStep1Token(preview.token);
      if (preview.needsTotp) {
        setStep('totp');
        setPassword(''); // step-1 token replaces the password from here on
        return;
      }
      const ok = await finishSignIn({});
      if (!ok) setError('Invalid email or password.');
    } finally {
      setBusy(false);
    }
  }

  async function onTotp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const ok = await finishSignIn({ totpCode: code.trim() });
      if (!ok) {
        setError("That authenticator code isn't correct. Enter the current 6-digit code and try again.");
        setCode('');
      }
    } finally {
      setBusy(false);
    }
  }

  function backToCredentials() {
    setStep('credentials');
    setStep1Token('');
    setCode('');
    setError(null);
  }

  const alert = error && (
    <div className="flex items-start gap-3 rounded-lg border-l-4 border-red-500 bg-red-50 p-3 text-sm text-red-700" role="alert">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{error}</span>
    </div>
  );

  if (step === 'totp') {
    return (
      <div className="rounded-2xl bg-white p-8 shadow-xl ring-1 ring-slate-200/60">
        <div className="mb-5 flex gap-1.5" aria-hidden="true">
          <span className="h-1 flex-1 rounded-full bg-indigo-600" />
          <span className="h-1 flex-1 rounded-full bg-indigo-600" />
        </div>
        <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
          <ShieldCheck className="h-6 w-6" />
        </span>
        <h1 className="text-2xl font-bold text-slate-900">Two-step verification</h1>
        <p className="mb-6 mt-1 text-sm text-slate-500">
          Password accepted for <span className="font-semibold text-slate-700">{email.trim().toLowerCase()}</span>. Enter the
          6-digit code from your authenticator app to finish signing in.
        </p>
        <form onSubmit={onTotp} className="flex flex-col gap-5">
          {alert}
          <Input
            label="Authenticator code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="••••••"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="h-14 text-center text-2xl font-bold tracking-[0.4em]"
            autoFocus
          />
          <Button type="submit" size="lg" loading={busy} className="mt-1 w-full" disabled={code.length !== 6}>
            Verify &amp; sign in
          </Button>
        </form>
        <button type="button" onClick={backToCredentials} className="mx-auto mt-5 flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-700">
          <ArrowLeft className="h-4 w-4" /> Back to sign in
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white p-8 shadow-xl ring-1 ring-slate-200/60">
      <h1 className="text-2xl font-bold text-slate-900">Welcome back</h1>
      <p className="mb-6 mt-1 text-sm text-slate-500">Sign in to your KiroCMS account.</p>

      <form onSubmit={onCredentials} className="flex flex-col gap-5">
        {alert}
        <Input
          label="Email"
          type="email"
          autoComplete="username"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
        />
        <div className="relative">
          <Input
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => setCapsOn(e.getModifierState?.('CapsLock') ?? false)}
            onKeyUp={(e) => setCapsOn(e.getModifierState?.('CapsLock') ?? false)}
            required
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-3 top-[34px] text-slate-400 transition-colors hover:text-slate-600"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
          {capsOn && <p className="mt-1 text-xs text-red-600">Caps Lock is on.</p>}
        </div>

        <Button type="submit" size="lg" loading={busy} className="mt-1 w-full">
          Sign in
        </Button>
      </form>

      <div className="mt-5 flex flex-col gap-2 text-center">
        <p className="text-sm text-slate-500">
          <Link href="/forgot-password" className="font-medium text-indigo-600 hover:text-indigo-700">
            Forgot your password?
          </Link>
        </p>
        <p className="text-sm text-slate-500">
          Don&apos;t have an account?{' '}
          <Link href="/register" className="font-medium text-indigo-600 hover:text-indigo-700">
            Create one
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
