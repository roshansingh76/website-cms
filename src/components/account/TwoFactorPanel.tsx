'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { generate2FASecret, enable2FA, disable2FA } from '@/actions/auth';

interface TwoFactorPanelProps {
  userId: number;
  initiallyEnabled: boolean;
}

export function TwoFactorPanel({ userId, initiallyEnabled }: TwoFactorPanelProps) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const result = await generate2FASecret(userId);
      if (result.success && result.data) {
        setSecret(result.data.secret);
        setOtpauthUrl(result.data.otpauthUrl);
      } else if (!result.success) {
        setError(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleEnable() {
    setLoading(true);
    setError(null);
    try {
      const result = await enable2FA(userId, code.trim());
      if (result.success) {
        setEnabled(true);
        setCode('');
        setSecret(null);
        setOtpauthUrl(null);
        setMessage('Two-factor authentication is now enabled.');
      } else {
        setError(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDisable() {
    setLoading(true);
    setError(null);
    try {
      const result = await disable2FA(userId, code.trim());
      if (result.success) {
        setEnabled(false);
        setCode('');
        setMessage('Two-factor authentication has been disabled.');
      } else {
        setError(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-sm space-y-4">
      <p className="text-sm text-gray-600">
        Two-factor authentication adds a second layer of security to your account using a
        time-based one-time code from an authenticator app.
      </p>
      <p className="text-sm">
        Status:{' '}
        <span className={enabled ? 'font-semibold text-green-600' : 'font-semibold text-gray-500'}>
          {enabled ? 'Enabled' : 'Disabled'}
        </span>
      </p>

      {!enabled && !secret && (
        <Button type="button" loading={loading} onClick={() => void handleGenerate()}>
          Enable 2FA
        </Button>
      )}

      {!enabled && secret && (
        <div className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
          <p className="text-sm text-gray-700">
            Add this secret (or the otpauth URI) to your authenticator app, then enter the
            6-digit code it shows to confirm:
          </p>
          <code className="block break-all rounded bg-white px-3 py-2 font-mono text-sm">{secret}</code>
          {otpauthUrl && (
            <code className="block break-all rounded bg-white px-3 py-2 font-mono text-xs text-gray-500">
              {otpauthUrl}
            </code>
          )}
          <Input
            label="Verification code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
          />
          <Button type="button" loading={loading} disabled={code.length !== 6} onClick={() => void handleEnable()}>
            Confirm &amp; enable
          </Button>
        </div>
      )}

      {enabled && (
        <div className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
          <p className="text-sm text-gray-700">
            Enter a current code from your authenticator app to disable 2FA.
          </p>
          <Input
            label="Verification code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
          />
          <Button
            type="button"
            variant="destructive"
            loading={loading}
            disabled={code.length !== 6}
            onClick={() => void handleDisable()}
          >
            Disable 2FA
          </Button>
        </div>
      )}

      {message && <p className="text-sm text-green-600">{message}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
