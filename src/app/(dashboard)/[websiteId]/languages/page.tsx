'use client';

import React, { useState, useEffect } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { addLanguage, removeLanguage, setDefaultLanguage, getLanguages } from '@/actions/languages';
import { Button } from '@/components/ui/Button';
import { Plus, Trash2, Star } from 'lucide-react';

interface LanguagesPageProps {
  params: Promise<{ websiteId: string }>;
}

const AVAILABLE_LANGUAGES: Array<{ code: string; name: string }> = [
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'es', name: 'Spanish' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'nl', name: 'Dutch' },
  { code: 'hi', name: 'Hindi' },
  { code: 'ar', name: 'Arabic' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ja', name: 'Japanese' },
];

export default function LanguagesPage({ params }: LanguagesPageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [languages, setLanguages] = useState<string[]>([]);
  const [defaultLang, setDefaultLang] = useState('en');
  const [addCode, setAddCode] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    params.then(async ({ websiteId: wId }) => {
      const id = parsePositiveSafeInteger(wId);
      setWebsiteId(id);
      if (!id) return;
      const result = await getLanguages(id);
      if (result.success && result.data) {
        setLanguages(result.data.languages ?? []);
        setDefaultLang(result.data.defaultLanguage ?? 'en');
      }
    });
  }, [params]);

  async function handleAdd() {
    if (!addCode || !websiteId || languages.includes(addCode)) return;
    setLoading(true);
    try {
      await addLanguage(websiteId, addCode);
      setLanguages((prev) => [...prev, addCode]);
      setAddCode('');
    } finally {
      setLoading(false);
    }
  }

  async function handleRemove(code: string) {
    if (code === defaultLang || !websiteId) return;
    setLoading(true);
    try {
      await removeLanguage(websiteId, code);
      setLanguages((prev) => prev.filter((l) => l !== code));
    } finally {
      setLoading(false);
    }
  }

  async function handleSetDefault(code: string) {
    if (!websiteId) return;
    setLoading(true);
    try {
      await setDefaultLanguage(websiteId, code);
      setDefaultLang(code);
    } finally {
      setLoading(false);
    }
  }

  const langName = (code: string) =>
    AVAILABLE_LANGUAGES.find((l) => l.code === code)?.name ?? code;

  const addableLanguages = AVAILABLE_LANGUAGES.filter((l) => !languages.includes(l.code));

  return (
    <div className="p-8">
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Languages</h1>

      <div className="mb-6 max-w-md">
        <div className="mb-2 text-sm font-medium text-gray-700">Active languages</div>
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          {languages.map((code) => (
            <div
              key={code}
              className="flex items-center justify-between border-b border-gray-100 px-4 py-3 last:border-b-0"
            >
              <div className="flex items-center gap-2">
                <span className="font-medium text-gray-900">{langName(code)}</span>
                <span className="font-mono text-xs text-gray-400">({code})</span>
                {code === defaultLang && (
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700">
                    Default
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                {code !== defaultLang && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleSetDefault(code)}
                    title="Set as default"
                    className="rounded p-1 text-gray-400 hover:text-yellow-500"
                  >
                    <Star size={15} />
                  </button>
                )}
                <button
                  type="button"
                  disabled={loading || code === defaultLang}
                  onClick={() => handleRemove(code)}
                  title={code === defaultLang ? 'Cannot remove the default language' : 'Remove'}
                  className="rounded p-1 text-gray-400 hover:text-red-500 disabled:opacity-30"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
          {languages.length === 0 && (
            <div className="py-6 text-center text-sm text-gray-400">No languages configured.</div>
          )}
        </div>
      </div>

      {/* Add language */}
      <div className="flex max-w-md items-end gap-3">
        <div className="flex-1">
          <label className="mb-1 block text-sm font-medium text-gray-700">Add language</label>
          <select
            value={addCode}
            onChange={(e) => setAddCode(e.target.value)}
            className="h-10 w-full rounded-md border border-gray-300 px-3 text-sm"
          >
            <option value="">Select a language…</option>
            {addableLanguages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name} ({l.code})
              </option>
            ))}
          </select>
        </div>
        <Button disabled={!addCode} loading={loading} onClick={handleAdd}>
          <Plus size={15} />
          Add
        </Button>
      </div>
    </div>
  );
}
