'use client';

import React, { useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { updateProfile } from '@/actions/auth';

export function ProfileForm({ initialName, email }: { initialName: string; email: string }) {
  const [name, setName] = useState(initialName);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setSaved(false);
    setError(null);
    try {
      const result = await updateProfile({ name: name.trim() });
      if (result.success) setSaved(true);
      else setError(result.error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="max-w-sm space-y-4">
      <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} required />
      <div>
        <label className="mb-1 block text-sm font-medium text-gray-700">Email</label>
        <input
          type="email"
          value={email}
          disabled
          className="h-10 w-full rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-500"
        />
        <p className="mt-1 text-xs text-gray-400">Email cannot be changed here.</p>
      </div>
      {saved && <p className="text-sm text-green-600">Saved</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="submit" loading={loading}>
        Save changes
      </Button>
    </form>
  );
}
