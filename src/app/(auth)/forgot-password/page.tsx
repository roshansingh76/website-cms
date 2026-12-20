'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { requestPasswordReset } from '@/actions/auth';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const result = await requestPasswordReset({ email: email.trim() });
      if (result.success) setSent(true);
      else setError(result.error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-xl ring-1 ring-slate-200/60 p-8">
      <h1 className="text-2xl font-bold text-slate-900">Forgot your password?</h1>
      <p className="text-sm text-slate-500 mt-1 mb-6">
        Enter your email and we&apos;ll send you a reset link valid for 1 hour.
      </p>

      {sent ? (
        <div className="flex items-start gap-3 p-3 rounded-lg bg-green-50 border-l-4 border-green-500 text-sm text-green-700">
          <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <span>
            If an account exists for that email, a reset link is on its way.{' '}
            <Link href="/login" className="font-medium underline">
              Back to sign in
            </Link>
          </span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <Input
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          {error && (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border-l-4 border-red-500 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" size="lg" loading={loading} className="w-full mt-1">
            Send reset link
          </Button>
        </form>
      )}

      <p className="mt-5 text-center text-sm text-slate-500">
        Remember your password?{' '}
        <Link href="/login" className="text-indigo-600 hover:text-indigo-700 font-medium">
          Sign in
        </Link>
      </p>
    </div>
  );
}
