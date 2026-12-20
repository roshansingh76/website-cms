'use client';

import React, { useState, useEffect } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { updateSeoSettings, createRedirect, listRedirects, getSeoSettings, deleteRedirect } from '@/actions/seo';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Plus, Trash2 } from 'lucide-react';

interface SeoPageProps {
  params: Promise<{ websiteId: string }>;
}

export default function SeoPage({ params }: SeoPageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [siteTitle, setSiteTitle] = useState('');
  const [defaultDescription, setDefaultDescription] = useState('');
  const [robotsRules, setRobotsRules] = useState('');
  const [analyticsId, setAnalyticsId] = useState('');
  const [searchConsoleCode, setSearchConsoleCode] = useState('');
  const [redirects, setRedirects] = useState<Array<{ id: number; fromPath: string; toPath: string; type: string }>>([]);
  const [newFrom, setNewFrom] = useState('');
  const [newTo, setNewTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    params.then(async ({ websiteId: wId }) => {
      const id = parsePositiveSafeInteger(wId);
      setWebsiteId(id);
      if (!id) return;
      const seoResult = await getSeoSettings(id);
      if (seoResult.success && seoResult.data) {
        const s = seoResult.data;
        const pickEn = (v: unknown) =>
          v && typeof v === 'object' ? String((v as Record<string, unknown>).en ?? '') : typeof v === 'string' ? v : '';
        setSiteTitle(pickEn(s.siteTitle));
        setDefaultDescription(pickEn(s.defaultDescription));
        setRobotsRules(s.robotsRules ?? '');
        setAnalyticsId(s.analyticsId ?? '');
        setSearchConsoleCode(s.searchConsoleCode ?? '');
      }
      const redirectResult = await listRedirects(id);
      if (redirectResult.success) {
        setRedirects(
          (redirectResult.data ?? []).map((r) => ({
            id: r.id,
            fromPath: r.fromPath,
            toPath: r.toPath,
            type: r.type,
          })),
        );
      }
    });
  }, [params]);

  async function handleSave() {
    if (!websiteId) return;
    setLoading(true);
    setSaved(false);
    try {
      await updateSeoSettings(websiteId, {
        siteTitle: { en: siteTitle },
        defaultDescription: { en: defaultDescription },
        robotsRules,
        analyticsId,
        searchConsoleCode,
      });
      setSaved(true);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddRedirect() {
    if (!newFrom || !newTo || !websiteId) return;
    const result = await createRedirect(websiteId, { fromPath: newFrom, toPath: newTo, type: 'PERMANENT' });
    if (result.success) {
      setRedirects((prev) => [
        ...prev,
        { id: result.data.id, fromPath: newFrom, toPath: newTo, type: result.data.type ?? 'PERMANENT' },
      ]);
      setNewFrom('');
      setNewTo('');
    }
  }

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">SEO settings</h1>
        <div className="flex items-center gap-3">
          {saved && <span className="text-sm text-green-600">Saved</span>}
          <Button loading={loading} onClick={handleSave}>
            Save
          </Button>
        </div>
      </div>

      <div className="max-w-2xl space-y-6">
        <Input
          label="Site title"
          value={siteTitle}
          onChange={(e) => setSiteTitle(e.target.value)}
        />
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Default meta description</label>
          <textarea
            value={defaultDescription}
            onChange={(e) => setDefaultDescription(e.target.value)}
            rows={3}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <Input
          label="Analytics ID (GA4 / GTM)"
          value={analyticsId}
          onChange={(e) => setAnalyticsId(e.target.value)}
          placeholder="G-XXXXXXXXXX"
        />
        <Input
          label="Google Search Console code"
          value={searchConsoleCode}
          onChange={(e) => setSearchConsoleCode(e.target.value)}
        />
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">robots.txt rules</label>
          <textarea
            value={robotsRules}
            onChange={(e) => setRobotsRules(e.target.value)}
            rows={5}
            placeholder="User-agent: *&#10;Disallow:"
            className="w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* Redirects */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Redirects
          </h2>
          <div className="mb-3 flex gap-2">
            <Input
              value={newFrom}
              onChange={(e) => setNewFrom(e.target.value)}
              placeholder="/old-path"
            />
            <Input
              value={newTo}
              onChange={(e) => setNewTo(e.target.value)}
              placeholder="/new-path"
            />
            <Button size="sm" onClick={handleAddRedirect}>
              <Plus size={14} />
              Add
            </Button>
          </div>
          <div className="overflow-hidden rounded-md border border-gray-200">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase tracking-wider text-gray-500">
                  <th className="px-3 py-2 text-left">From</th>
                  <th className="px-3 py-2 text-left">To</th>
                  <th className="px-3 py-2 text-left">Type</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {redirects.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100">
                    <td className="px-3 py-2 font-mono text-xs">{r.fromPath}</td>
                    <td className="px-3 py-2 font-mono text-xs">{r.toPath}</td>
                    <td className="px-3 py-2 text-gray-500">{r.type}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const result = await deleteRedirect(r.id);
                          if (result.success) setRedirects((prev) => prev.filter((x) => x.id !== r.id));
                        }}
                        className="text-gray-400 hover:text-red-500"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
                {redirects.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-gray-400">
                      No redirects.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
