'use client';

import React, { useState, useEffect } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { updateWebsite, archiveWebsite, deleteWebsite, getWebsite, createApiKey, listApiKeys, revokeApiKey } from '@/actions/websites';
import { listMediaAssets } from '@/actions/media';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useRouter } from 'next/navigation';
// REDESIGN v4.0: Domain & SSL, publish webhook and headless API keys.
import { Globe, KeyRound, Copy, Check, ExternalLink, ShieldCheck } from 'lucide-react';

// REDESIGN v3.2: the original page's "Logo & favicon" boxes were static
// placeholders (dashed divs with the word "Upload" — no <input>, no handler),
// so logos could never be uploaded from Website settings. This version wires
// each slot to the existing backend: POST /api/media/upload (same endpoint
// the Media page uses) → updateWebsite({ logoLightId | logoDarkId |
// faviconId }). Images show a live preview once set, with Replace/Remove.

type LogoField = 'logoLightId' | 'logoDarkId' | 'faviconId';

interface WebsiteSettingsPageProps {
  params: Promise<{ websiteId: string }>;
}

const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Sydney',
];

const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'es', name: 'Spanish' },
];

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';

export default function WebsiteSettingsPage({ params }: WebsiteSettingsPageProps) {
  const router = useRouter();
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [defaultLanguage, setDefaultLanguage] = useState('en');
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Logo / favicon state
  const [logoIds, setLogoIds] = useState<Record<LogoField, number | null>>({
    logoLightId: null,
    logoDarkId: null,
    faviconId: null,
  });
  const [mediaById, setMediaById] = useState<Record<number, string>>({});
  const [busyField, setBusyField] = useState<LogoField | null>(null);

  // REDESIGN v4.0: domain / webhook / API key state
  const [siteUrl, setSiteUrl] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [domainBusy, setDomainBusy] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [apiKeys, setApiKeys] = useState<Array<{ id: number; name: string; prefix: string; createdAt: string | Date; lastUsedAt: string | Date | null; revokedAt: string | Date | null }>>([]);
  const [apiKeyName, setApiKeyName] = useState('');
  const [apiKeyBusy, setApiKeyBusy] = useState(false);
  const [newKeyRaw, setNewKeyRaw] = useState<string | null>(null);
  const [keyCopied, setKeyCopied] = useState(false);

  useEffect(() => {
    params.then(async ({ websiteId: wId }) => {
      const id = parsePositiveSafeInteger(wId);
      setWebsiteId(id);
      if (!id) return;
      const result = await getWebsite(id);
      if (result.success && result.data) {
        setName(result.data.name ?? '');
        setTimezone(result.data.timezone ?? 'UTC');
        setDefaultLanguage(result.data.defaultLanguage ?? 'en');
        setSiteUrl(result.data.siteUrl ?? '');
        setWebhookUrl(result.data.webhookUrl ?? '');
        setWebhookSecret(result.data.webhookSecret ?? '');
        setLogoIds({
          logoLightId: result.data.logoLightId ?? null,
          logoDarkId: result.data.logoDarkId ?? null,
          faviconId: result.data.faviconId ?? null,
        });
      }
      const media = await listMediaAssets(id).catch(() => null);
      if (media?.success && media.data) {
        setMediaById(Object.fromEntries(media.data.map((m) => [m.id, m.fileUrl])));
      }
      const keys = await listApiKeys(id).catch(() => null);
      if (keys?.success && keys.data) {
        setApiKeys(keys.data as unknown as typeof apiKeys);
      }
    });
  }, [params]);

  async function handleSave() {
    if (!websiteId) return;
    setLoading(true);
    setSaved(false);
    setError(null);
    try {
      const result = await updateWebsite(websiteId, { name, timezone, defaultLanguage });
      if (result.success) setSaved(true);
      else setError(result.error);
    } catch {
      setError('Could not save settings. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function logoPatch(field: LogoField, value: number | null) {
    return field === 'logoLightId'
      ? { logoLightId: value }
      : field === 'logoDarkId'
        ? { logoDarkId: value }
        : { faviconId: value };
  }

  async function handleLogoFile(field: LogoField, file: File | undefined) {
    if (!websiteId || !file) return;
    setBusyField(field);
    setError(null);
    setSaved(false);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('websiteId', String(websiteId));
      const res = await fetch('/api/media/upload', { method: 'POST', body: form });
      const body = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        asset?: { id: number; fileUrl: string };
      };
      if (!res.ok || !body.success || !body.asset) {
        setError(body.error ?? 'Upload failed. Please try again.');
        return;
      }
      const result = await updateWebsite(websiteId, logoPatch(field, body.asset.id));
      if (!result.success) {
        setError(result.error);
        return;
      }
      setLogoIds((prev) => ({ ...prev, [field]: body.asset!.id }));
      setMediaById((prev) => ({ ...prev, [body.asset!.id]: body.asset!.fileUrl }));
      setSaved(true);
    } catch {
      setError('Upload failed. Please try again.');
    } finally {
      setBusyField(null);
    }
  }

  async function handleLogoRemove(field: LogoField) {
    if (!websiteId) return;
    setBusyField(field);
    setError(null);
    try {
      const result = await updateWebsite(websiteId, logoPatch(field, null));
      if (!result.success) {
        setError(result.error);
        return;
      }
      setLogoIds((prev) => ({ ...prev, [field]: null }));
      setSaved(true);
    } catch {
      setError('Could not remove the image. Please try again.');
    } finally {
      setBusyField(null);
    }
  }

  function renderLogoSlot(label: string, field: LogoField, hint: string) {
    const currentId = logoIds[field];
    const previewUrl = currentId != null ? mediaById[currentId] : undefined;
    const busy = busyField === field;
    return (
      <div>
        <p className="mb-1 text-sm font-medium text-gray-700">{label}</p>
        <label
          className="flex h-28 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-md border-2 border-dashed border-gray-300 bg-white px-2 text-center text-sm text-gray-400 transition-colors hover:border-indigo-400 hover:text-indigo-600"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleLogoFile(field, e.dataTransfer.files?.[0]);
          }}
        >
          <input
            type="file"
            accept={IMAGE_ACCEPT}
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              void handleLogoFile(field, e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {busy ? (
            <span>Uploading…</span>
          ) : previewUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt={label}
                className={field === 'faviconId' ? 'h-10 w-10 object-contain' : 'max-h-16 max-w-full object-contain'}
              />
              <span className="text-xs font-medium">Click to replace, or drop a new image</span>
            </>
          ) : (
            <>
              <span className="font-medium">Click to upload</span>
              <span className="text-xs">{hint}</span>
            </>
          )}
        </label>
        {currentId != null && !busy && (
          <button
            type="button"
            onClick={() => void handleLogoRemove(field)}
            className="mt-1 text-xs font-medium text-rose-600 hover:text-rose-700"
          >
            Remove
          </button>
        )}
      </div>
    );
  }

  // REDESIGN v4.0: domain validation mirrors the server normalizer.
  function normalizeDomainInput(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
    try {
      const url = new URL(withScheme);
      if (!url.hostname.includes('.') && url.hostname !== 'localhost') return 'ERR_INCOMPLETE';
      const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
      return url.origin + path;
    } catch {
      return 'ERR_INVALID';
    }
  }

  async function handleSaveDomain() {
    if (!websiteId) return;
    const normalized = normalizeDomainInput(siteUrl);
    if (normalized === 'ERR_INCOMPLETE') { setError('That domain looks incomplete — include a dot, e.g. example.com.'); return; }
    if (normalized === 'ERR_INVALID') { setError('Enter a valid public site URL, e.g. https://www.example.com.'); return; }
    setDomainBusy(true);
    setError(null);
    setSaved(false);
    try {
      const result = await updateWebsite(websiteId, { siteUrl: normalized ?? '' });
      if (result.success && result.data) {
        setSiteUrl(result.data.siteUrl ?? '');
        setSaved(true);
      } else {
        setError(result.success ? 'Domain was not saved.' : result.error);
      }
    } finally {
      setDomainBusy(false);
    }
  }

  function handleGenerateWebhookSecret() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    setWebhookSecret(hex);
  }

  async function handleSaveWebhook() {
    if (!websiteId) return;
    const trimmedUrl = webhookUrl.trim();
    if (trimmedUrl) {
      try {
        const url = new URL(trimmedUrl);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
      } catch {
        setError('Webhook URL must be a full URL starting with https://.');
        return;
      }
    }
    setWebhookBusy(true);
    setError(null);
    setSaved(false);
    try {
      const result = await updateWebsite(websiteId, { webhookUrl: trimmedUrl, webhookSecret: webhookSecret.trim() });
      if (result.success && result.data) {
        setWebhookUrl(result.data.webhookUrl ?? '');
        setWebhookSecret(result.data.webhookSecret ?? '');
        setSaved(true);
      } else {
        setError(result.success ? 'Webhook was not saved.' : result.error);
      }
    } finally {
      setWebhookBusy(false);
    }
  }

  async function reloadApiKeys() {
    if (!websiteId) return;
    const keys = await listApiKeys(websiteId).catch(() => null);
    if (keys?.success && keys.data) setApiKeys(keys.data as unknown as typeof apiKeys);
  }

  async function handleCreateApiKey() {
    if (!websiteId) return;
    setApiKeyBusy(true);
    setError(null);
    setKeyCopied(false);
    try {
      const result = await createApiKey(websiteId, apiKeyName.trim() || undefined);
      if (result.success && result.data) {
        setNewKeyRaw(result.data.key);
        setApiKeyName('');
        await reloadApiKeys();
      } else {
        setError(result.success ? 'API key was not created.' : result.error);
      }
    } finally {
      setApiKeyBusy(false);
    }
  }

  async function handleRevokeApiKey(id: number) {
    if (!websiteId) return;
    if (!confirm('Revoke this API key? Any external site using it will lose API access immediately.')) return;
    setApiKeyBusy(true);
    setError(null);
    try {
      const result = await revokeApiKey(websiteId, id);
      if (result.success) await reloadApiKeys();
      else setError(result.error);
    } finally {
      setApiKeyBusy(false);
    }
  }

  async function handleCopyNewKey() {
    if (!newKeyRaw) return;
    try {
      await navigator.clipboard.writeText(newKeyRaw);
      setKeyCopied(true);
    } catch {
      setError('Could not copy automatically — select the key text and copy manually.');
    }
  }

  async function handleArchive() {
    if (!confirm('Archive this website? It will no longer be accessible to visitors.')) return;
    if (!websiteId) return;
    await archiveWebsite(websiteId);
    router.push('/');
  }

  async function handleDelete() {
    if (!confirm('Permanently delete this website and all its content? This cannot be undone.'))
      return;
    if (!websiteId) return;
    await deleteWebsite(websiteId);
    router.push('/');
  }

  // REDESIGN v4.0: derived domain/SSL status for the checklist below.
  const normalizedSiteUrl = normalizeDomainInput(siteUrl);
  const domainValid = normalizedSiteUrl !== null && normalizedSiteUrl !== 'ERR_INCOMPLETE' && normalizedSiteUrl !== 'ERR_INVALID';
  const domainIsHttps = domainValid && normalizedSiteUrl.startsWith('https://');
  const domainHost = domainValid ? (() => { try { return new URL(normalizedSiteUrl).host; } catch { return ''; } })() : '';
  const fmtKeyDate = (v: string | Date | null): string => {
    if (!v) return '—';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const hasActiveKey = apiKeys.some((k) => !k.revokedAt);

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Website settings</h1>
        <div className="flex items-center gap-3">
          {saved && <span className="text-sm text-green-600">Saved</span>}
          <Button loading={loading} onClick={handleSave}>
            Save
          </Button>
        </div>
      </div>

      {error && (
        <p className="mb-4 max-w-lg rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      <div className="max-w-lg space-y-6">
        <Input
          label="Site name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Timezone</label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="h-10 rounded-md border border-gray-300 px-3 text-sm"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Default language</label>
          <select
            value={defaultLanguage}
            onChange={(e) => setDefaultLanguage(e.target.value)}
            className="h-10 rounded-md border border-gray-300 px-3 text-sm"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        {/* Logo / favicon — now functional (v3.2) */}
        <section>
          <h2 className="mb-1 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Logo &amp; favicon
          </h2>
          <p className="mb-3 text-xs text-gray-400">
            PNG, JPG, WebP, GIF or SVG. Uploaded files also appear in Media → they count toward your
            plan storage. Favicon: use a square PNG or SVG (.ico isn’t supported by the uploader).
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {renderLogoSlot('Logo (light)', 'logoLightId', 'For light backgrounds')}
            {renderLogoSlot('Logo (dark)', 'logoDarkId', 'For dark backgrounds')}
            {renderLogoSlot('Favicon', 'faviconId', 'Square PNG or SVG')}
          </div>
        </section>

        {/* REDESIGN v4.0: Domain & SSL + webhook + API keys */}
        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-gray-500">
            <Globe size={16} /> Domain &amp; SSL
          </h2>
          <p className="mt-2 text-sm text-gray-500">
            This CMS is <b>headless</b>: your public website lives on your own domain (your frontend/host),
            and this panel serves it content through the API below. The SSL certificate for <i>this CMS
            domain</i> is provided by your hosting/server — there is no certificate to upload or renew
            here. For your <i>public</i> domain, enable HTTPS at your frontend host (e.g. Vercel,
            Netlify, Cloudflare) and enter its https address here.
          </p>
          <div className="mt-4 flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Public site URL (your domain)</label>
            <div className="flex gap-2">
              <input
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
                placeholder="https://www.your-domain.com"
                className="h-10 min-w-0 flex-1 rounded-md border border-gray-300 px-3 text-sm"
              />
              <Button loading={domainBusy} onClick={() => void handleSaveDomain()}>Save domain</Button>
            </div>
            {domainValid && (
              <p className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${domainIsHttps ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
                  <ShieldCheck size={12} /> {domainIsHttps ? 'HTTPS domain configured' : 'Insecure http:// — switch to https://'}
                </span>
                <span className="text-gray-400">{domainHost}</span>
                {domainValid && (
                  <a href={normalizedSiteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-800">
                    Open site <ExternalLink size={12} />
                  </a>
                )}
              </p>
            )}
            {!siteUrl.trim() && <p className="text-xs text-gray-400">No public domain connected yet.</p>}
          </div>

          <div className="mt-4 space-y-1.5 rounded-md bg-gray-50 p-3 text-sm text-gray-600">
            <p className="font-medium text-gray-800">Connection checklist</p>
            <p className="flex items-center gap-2">{domainValid ? <Check size={15} className="text-green-600" /> : <span className="inline-block h-[15px] w-[15px] rounded-full border border-gray-300" />} 1. Public domain URL saved above</p>
            <p className="flex items-center gap-2">{domainIsHttps ? <Check size={15} className="text-green-600" /> : <span className="inline-block h-[15px] w-[15px] rounded-full border border-gray-300" />} 2. HTTPS enabled for that domain at your frontend host</p>
            <p className="flex items-center gap-2">{hasActiveKey ? <Check size={15} className="text-green-600" /> : <span className="inline-block h-[15px] w-[15px] rounded-full border border-gray-300" />} 3. API key created below and used by your frontend (server-side)</p>
            <p className="flex items-center gap-2">{webhookUrl.trim() ? <Check size={15} className="text-green-600" /> : <span className="inline-block h-[15px] w-[15px] rounded-full border border-gray-300" />} 4. Publish webhook set below so your frontend revalidates on publish (recommended)</p>
          </div>
        </section>

        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">Publish webhook</h2>
          <p className="mt-2 text-sm text-gray-500">
            After every publish, this CMS POSTs to your webhook URL (signed with your secret in the{' '}
            <code className="rounded bg-gray-100 px-1 text-xs">X-CMS-Signature</code> header) so your frontend
            can refresh its cache. Leave blank to disable.
          </p>
          <div className="mt-3 grid gap-3">
            <Input label="Webhook URL" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://www.your-domain.com/api/revalidate" />
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Webhook secret</label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder="Shared secret between this CMS and your frontend"
                  className="h-10 min-w-0 flex-1 rounded-md border border-gray-300 px-3 text-sm"
                />
                <Button variant="secondary" onClick={handleGenerateWebhookSecret}>Generate</Button>
              </div>
            </div>
            <div>
              <Button loading={webhookBusy} onClick={() => void handleSaveWebhook()}>Save webhook</Button>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-gray-500">
            <KeyRound size={16} /> Headless API keys
          </h2>
          <p className="mt-2 text-sm text-gray-500">
            Your external frontend reads published pages/posts from this CMS’s headless API
            (<code className="rounded bg-gray-100 px-1 text-xs">/api/v1</code>) using one of these keys.
            Use the key server-to-server in your frontend — do not ship it in browser JavaScript.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={apiKeyName}
              onChange={(e) => setApiKeyName(e.target.value)}
              placeholder="Key name (e.g. Production frontend)"
              className="h-10 min-w-0 flex-1 rounded-md border border-gray-300 px-3 text-sm"
            />
            <Button loading={apiKeyBusy} onClick={() => void handleCreateApiKey()}>Create key</Button>
          </div>

          {newKeyRaw && (
            <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3">
              <p className="text-sm font-medium text-amber-800">Copy your new API key now — it is shown only once:</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-1.5 text-xs text-gray-800">{newKeyRaw}</code>
                <Button size="sm" variant="secondary" onClick={() => void handleCopyNewKey()}>
                  {keyCopied ? <Check size={13} /> : <Copy size={13} />} {keyCopied ? 'Copied' : 'Copy'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setNewKeyRaw(null); setKeyCopied(false); }}>Done</Button>
              </div>
            </div>
          )}

          {apiKeys.length === 0 ? (
            <p className="mt-3 text-sm text-gray-400">No API keys yet. Create one above and add it to your frontend’s server environment.</p>
          ) : (
            <ul className="mt-3 divide-y divide-gray-100 text-sm">
              {apiKeys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-2 py-2.5">
                  <span className="font-medium text-gray-800">{k.name}</span>
                  <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">{k.prefix}••••••</code>
                  {k.revokedAt ? (
                    <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">Revoked</span>
                  ) : (
                    <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-700">Active</span>
                  )}
                  <span className="text-xs text-gray-400">
                    Created {fmtKeyDate(k.createdAt)} · Last used {k.lastUsedAt ? fmtKeyDate(k.lastUsedAt) : 'never'}
                  </span>
                  {!k.revokedAt && (
                    <Button size="sm" variant="ghost" className="ml-auto text-red-500" loading={apiKeyBusy} onClick={() => void handleRevokeApiKey(k.id)}>
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Danger zone */}
        <section className="rounded-lg border border-red-200 bg-red-50 p-5">
          <h2 className="mb-4 text-sm font-semibold text-red-700">Danger zone</h2>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-gray-900">Archive website</p>
                <p className="text-xs text-gray-500">
                  Takes the site offline but keeps all content.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={handleArchive}>
                Archive
              </Button>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-gray-900">Delete website</p>
                <p className="text-xs text-gray-500">Permanently removes all content.</p>
              </div>
              <Button variant="destructive" size="sm" onClick={handleDelete}>
                Delete
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
