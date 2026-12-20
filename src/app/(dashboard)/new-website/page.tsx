'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { createWebsite, listPublishedTemplates } from '@/actions/websites';

type Step = 'template' | 'name' | 'done';

export default function NewWebsitePage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('template');
  const [selectedTemplate, setSelectedTemplate] = useState<number | null>(null);
  const [templates, setTemplates] = useState<Array<{ id: number; name: string; previewImage: string | null }>>([]);
  const [siteName, setSiteName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listPublishedTemplates().then((result) => {
      if (result.success) setTemplates(result.data);
    });
  }, []);

  async function handleCreate() {
    if (!selectedTemplate || !siteName.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const result = await createWebsite({ name: siteName, templateId: selectedTemplate, defaultLanguage: 'en' });
      if (result.success) {
        setStep('done');
      } else {
        setError(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  if (step === 'done') {
    return (
      <div className="flex min-h-full items-center justify-center p-8">
        <div className="text-center">
          <h2 className="mb-2 text-2xl font-bold text-gray-900">Website created!</h2>
          <p className="mb-6 text-gray-600">Your new site is ready to edit.</p>
          <Button onClick={() => router.push('/')}>Go to dashboard</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8">
      {/* Step indicator */}
      <div className="mb-8 flex items-center gap-3 text-sm">
        <span className={step === 'template' ? 'font-semibold text-blue-600' : 'text-gray-400'}>
          1. Choose template
        </span>
        <span className="text-gray-300">›</span>
        <span className={step === 'name' ? 'font-semibold text-blue-600' : 'text-gray-400'}>
          2. Site name
        </span>
      </div>

      {step === 'template' && (
        <div>
          <h1 className="mb-6 text-2xl font-bold text-gray-900">Choose a template</h1>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedTemplate(tpl.id)}
                className={`rounded-lg border-2 p-4 text-left transition-colors ${
                  selectedTemplate === tpl.id
                    ? 'border-blue-600 bg-blue-50'
                    : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
              >
                <div className="mb-2 h-24 rounded bg-gray-100" />
                <p className="font-semibold text-gray-900">{tpl.name}</p>
                {tpl.previewImage && <p className="text-sm text-gray-500">{tpl.previewImage}</p>}
              </button>
            ))}
          </div>
          <div className="mt-6">
            <Button disabled={!selectedTemplate} onClick={() => setStep('name')}>
              Continue
            </Button>
          </div>
        </div>
      )}

      {step === 'name' && (
        <div className="max-w-sm">
          <h1 className="mb-6 text-2xl font-bold text-gray-900">Name your website</h1>
          <Input
            label="Site name"
            value={siteName}
            onChange={(e) => setSiteName(e.target.value)}
            placeholder="Acme Corp"
          />
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          <div className="mt-6 flex gap-3">
            <Button variant="secondary" onClick={() => setStep('template')}>
              Back
            </Button>
            <Button disabled={!siteName.trim()} loading={loading} onClick={handleCreate}>
              Create website
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
