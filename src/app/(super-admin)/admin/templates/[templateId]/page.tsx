'use client';

import React, { useState, useEffect } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { updateTemplate, publishTemplate, retireTemplate, getTemplate, listSectionTypesAdmin } from '@/actions/super-admin';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';

interface TemplateEditorPageProps {
  params: Promise<{ templateId: string }>;
}

const SECTION_TYPES = [
  'header',
  'hero',
  'about',
  'services',
  'gallery',
  'testimonials',
  'team',
  'faq',
  'cta',
  'contact',
  'blog-listing',
  'embed',
  'footer',
];

export default function TemplateEditorPage({ params }: TemplateEditorPageProps) {
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [previewImage, setPreviewImage] = useState('');
  const [checkedSections, setCheckedSections] = useState<string[]>([]);
  const [defaultThemeJson, setDefaultThemeJson] = useState('{}');
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('');
  const [availableSections, setAvailableSections] = useState<string[]>(SECTION_TYPES);

  useEffect(() => {
    params.then(async ({ templateId: tId }) => {
      const id = parsePositiveSafeInteger(tId);
      setTemplateId(id);
      if (!id) return;
      const [templateResult, typesResult] = await Promise.all([
        getTemplate(id),
        listSectionTypesAdmin(),
      ]);
      if (typesResult.success && typesResult.data && typesResult.data.length > 0) {
        setAvailableSections(typesResult.data.map((t) => t.key));
      }
      if (!templateResult.success || !templateResult.data) return;
      const t = templateResult.data;
      setName(t.name ?? '');
      setPreviewImage(t.previewImage ?? '');
      setStatus(t.status ?? '');
      setDefaultThemeJson(JSON.stringify(t.defaultTheme ?? {}, null, 2));
      const supported = t.supportedSections as unknown as
        | string[]
        | { sections?: Array<{ key: string } | string> }
        | null;
      const keys: string[] = Array.isArray(supported)
        ? supported.map((s) => (typeof s === 'string' ? s : String((s as { key: string }).key)))
        : (supported?.sections ?? []).map((s) => (typeof s === 'string' ? s : s.key));
      if (keys.length > 0) setCheckedSections(keys);
    });
  }, [params]);

  async function handleSave() {
    if (!templateId) return;
    setJsonError(null);
    let parsedTheme: Record<string, unknown> = {};
    try {
      parsedTheme = JSON.parse(defaultThemeJson);
    } catch {
      setJsonError('Default theme is not valid JSON.');
      return;
    }
    setLoading(true);
    setSaved(false);
    try {
      await updateTemplate(templateId, {
        name,
        previewImage: previewImage || null,
        defaultTheme: parsedTheme,
        supportedSectionKeys: checkedSections,
      });
      setSaved(true);
    } finally {
      setLoading(false);
    }
  }

  function toggleSection(key: string) {
    setCheckedSections((prev) =>
      prev.includes(key) ? prev.filter((s) => s !== key) : [...prev, key],
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">
          Edit template{status && <span className="ml-2 text-sm font-medium capitalize text-gray-400">({status})</span>}
        </h1>
        <div className="flex items-center gap-3">
          {saved && <span className="text-sm text-green-600">Saved</span>}
          <Button variant="secondary" size="sm" onClick={() => templateId && publishTemplate(templateId)}>
            Publish
          </Button>
          <Button variant="ghost" size="sm" onClick={() => templateId && retireTemplate(templateId)}>
            Retire
          </Button>
          <Button loading={loading} onClick={handleSave}>
            Save
          </Button>
        </div>
      </div>

      <div className="max-w-2xl space-y-6">
        <Input label="Template name" value={name} onChange={(e) => setName(e.target.value)} />
        <Input
          label="Preview image URL"
          type="url"
          value={previewImage}
          onChange={(e) => setPreviewImage(e.target.value)}
          placeholder="https://…"
        />

        {/* Supported sections */}
        <div>
          <p className="mb-2 text-sm font-medium text-gray-700">Supported section types</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {availableSections.map((key) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={checkedSections.includes(key)}
                  onChange={() => toggleSection(key)}
                  className="h-4 w-4 rounded text-blue-600"
                />
                <span className="capitalize">{key.replace(/_/g, ' ')}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Default theme JSON */}
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Default theme (JSON)</label>
          <textarea
            value={defaultThemeJson}
            onChange={(e) => setDefaultThemeJson(e.target.value)}
            rows={10}
            className="w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {jsonError && <p className="text-xs text-red-600">{jsonError}</p>}
        </div>
      </div>
    </div>
  );
}
