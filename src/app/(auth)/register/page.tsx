'use client';

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import Link from 'next/link';
import { Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { listRegistrationPlans, register as registerAction } from '@/actions/auth';

interface RegisterFormValues {
  tenantName: string;
  name: string;
  email: string;
  password: string;
  planId: number;
}

export default function RegisterPage() {
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [plans, setPlans] = useState<Array<{ id: number; name: string }>>([]);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    defaultValues: { planId: 0 },
  });

  useEffect(() => {
    listRegistrationPlans().then((result) => {
      if (result.success) {
        setPlans(result.data);
        if (result.data.length) setValue('planId', result.data[0].id);
      }
    });
  }, [setValue]);

  async function onSubmit(values: RegisterFormValues) {
    setStatus('idle');
    setMessage(null);
    setLoading(true);
    try {
      const result = await registerAction(values);
      if (result.success) {
        setStatus('success');
        setMessage('Account created! You can now sign in.');
      } else {
        setStatus('error');
        setMessage(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-xl ring-1 ring-slate-200/60 p-8">
      <h1 className="text-2xl font-bold text-slate-900">Create your account</h1>
      <p className="text-sm text-slate-500 mt-1 mb-6">Start publishing in minutes — no credit card required.</p>

      {status === 'success' ? (
        <div className="flex items-start gap-3 p-3 rounded-lg bg-green-50 border-l-4 border-green-500 text-sm text-green-700">
          <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <span>
            {message}{' '}
            <Link href="/login" className="font-medium underline">
              Sign in
            </Link>
          </span>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
          <Input
            label="Company name"
            type="text"
            error={errors.tenantName?.message}
            {...register('tenantName', { required: 'Company name is required' })}
          />
          <Input
            label="Your name"
            type="text"
            error={errors.name?.message}
            {...register('name', { required: 'Name is required' })}
          />
          <Input
            label="Email"
            type="email"
            autoComplete="email"
            error={errors.email?.message}
            {...register('email', { required: 'Email is required' })}
          />

          <div className="relative">
            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              error={errors.password?.message}
              {...register('password', {
                required: 'Password is required',
                minLength: { value: 8, message: 'Minimum 8 characters' },
              })}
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

          {plans.length > 0 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-slate-600">Plan</span>
              <select
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition-all hover:border-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/20"
                defaultValue={plans[0]?.id}
                onChange={(e) => setValue('planId', Number(e.target.value), { shouldValidate: true })}
                disabled={loading}
              >
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>{plan.name}</option>
                ))}
              </select>
            </label>
          )}

          {status === 'error' && message && (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border-l-4 border-red-500 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <span>{message}</span>
            </div>
          )}

          <Button type="submit" size="lg" loading={loading} className="w-full mt-1">
            Create account
          </Button>
        </form>
      )}

      <p className="mt-5 text-center text-sm text-slate-500">
        Already have an account?{' '}
        <Link href="/login" className="text-indigo-600 hover:text-indigo-700 font-medium">
          Sign in
        </Link>
      </p>
    </div>
  );
}
