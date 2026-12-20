'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { resetPassword } from '@/actions/auth';

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const result = await resetPassword({ token, password });
      if (result.success) setDone(true);
      else setError(result.error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-xl ring-1 ring-slate-200/60 p-8">
      <h1 className="text-2xl font-bold text-slate-900">Set a new password</h1>
      <p className="text-sm text-slate-500 mt-1 mb-6">
        Choose a strong password of at least 8 characters.
      </p>

      {done ? (
        <div className="flex items-start gap-3 p-3 rounded-lg bg-green-50 border-l-4 border-green-500 text-sm text-green-700">
          <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <span>
            Your password has been reset.{' '}
            <Link href="/login" className="font-medium underline">
              Sign in
            </Link>
          </span>
        </div>
      ) : !token ? (
        <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border-l-4 border-red-500 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <span>
            This reset link is missing its token. Request a new one from the{' '}
            <Link href="/forgot-password" className="font-medium underline">
              forgot password page
            </Link>
            .
          </span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="relative">
            <Input
              label="New password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-[34px] text-slate-400 hover:text-slate-600 transition-colors"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border-l-4 border-red-500 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" size="lg" loading={loading} className="w-full mt-1">
            Reset password
          </Button>
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-white rounded-2xl shadow-xl ring-1 ring-slate-200/60 p-8 text-sm text-slate-500">
          Loading…
        </div>
      }
    >
      <ResetPasswordInner />
    </Suspense>
  );
}
