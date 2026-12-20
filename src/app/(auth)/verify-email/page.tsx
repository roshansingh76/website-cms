'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { verifyEmail } from '@/actions/auth';

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const [status, setStatus] = useState<'working' | 'success' | 'error'>('working');
  const [message, setMessage] = useState<string | null>(null);
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;
    if (!token) {
      setStatus('error');
      setMessage(
        'This verification link is missing its token. Please request a new one from the email we sent you.',
      );
      return;
    }
    verifyEmail(token).then((result) => {
      if (result.success) {
        setStatus('success');
      } else {
        setStatus('error');
        setMessage(result.error);
      }
    });
  }, [token]);

  return (
    <div className="bg-white rounded-2xl shadow-xl ring-1 ring-slate-200/60 p-8 text-center">
      <h1 className="text-2xl font-bold text-slate-900 mb-1">Verify your email</h1>
      <p className="text-sm text-slate-500 mb-6">
        {status === 'working' ? 'Hang on while we confirm your address…' : 'Email verification'}
      </p>

      {status === 'working' && (
        <div className="flex justify-center py-4">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
        </div>
      )}

      {status === 'success' && (
        <div className="flex items-start gap-3 p-3 rounded-lg bg-green-50 border-l-4 border-green-500 text-sm text-green-700 text-left">
          <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <span>
            Your email is verified.{' '}
            <Link href="/login" className="font-medium underline">
              Sign in
            </Link>
          </span>
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border-l-4 border-red-500 text-sm text-red-700 text-left">
          <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <span>
            {message ?? 'This verification link is invalid or has expired.'}{' '}
            <Link href="/login" className="font-medium underline">
              Back to sign in
            </Link>
          </span>
        </div>
      )}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-white rounded-2xl shadow-xl ring-1 ring-slate-200/60 p-8 text-sm text-slate-500">
          Loading…
        </div>
      }
    >
      <VerifyEmailInner />
    </Suspense>
  );
}
