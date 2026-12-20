'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { tr } from '@/lib/i18n';
import { BACKGROUND_PRESETS } from '@/lib/layout';
import { Bold, ImagePlus, Italic, Link2, Plus, Search, Trash2, Upload } from 'lucide-react';

export interface SchemaProperty {
  type: string;
  title?: string;
  format?: string;
  enum?: string[];
  items?: SchemaProperty;
  properties?: Record<string, SchemaProperty>;
  'x-translatable'?: boolean;
}

export interface SectionSchema {
  type: string;
  properties: Record<string, SchemaProperty>;
}

export interface MediaOption {
  id: number;
  fileUrl: string;
}

/** A blog category offered by the Blog Listing section's picker. */
export interface CategoryOption {
  id: number;
  label: unknown;
}

/** A form offered by the Contact section's picker. */
export interface FormOption {
  id: number;
  label: string;
}

/** A page the editor can link to (raw translatable title/slug from Prisma). */
export interface PageOption {
  id: number;
  title: unknown;
  slug: unknown;
  isHome?: boolean;
}

export interface SectionEditorProps {
  schema: SectionSchema;
  value: Record<string, unknown>;
  onChange: (value: Record<string, unknown>) => void;
  language: string;
  /** REDESIGN v4.2: section type key — enables hero-only controls (alignment). */
  sectionTypeKey?: string;
  /** Optional media library assets used by `format: "image"` fields. */
  mediaAssets?: MediaOption[];
  /** Enables direct photo upload from image fields (POST /api/media/upload). */
  websiteId?: number;
  /** Pages offered by link fields (button href etc.) as a picker. */
  pages?: PageOption[];
  /** Blog categories offered by the Blog Listing section (categoryId field). */
  categories?: CategoryOption[];
  /** Forms offered by the Contact section (formId field). */
  forms?: FormOption[];
  /** Called after an in-editor upload so the host can refresh its media list. */
  onMediaUploaded?: (asset: MediaOption) => void;
  disabled?: boolean;
}

const NON_TRANSLATABLE_FORMATS = new Set(['image', 'url', 'color']);

function isTranslatable(prop: SchemaProperty): boolean {
  return (
    prop.type === 'string' &&
    prop['x-translatable'] !== false &&
    !NON_TRANSLATABLE_FORMATS.has(prop.format ?? '')
  );
}

function labelFor(key: string, prop: SchemaProperty): string {
  return prop.title ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

type RecordValue = Record<string, unknown>;

/** Reads the editable string for a field, handling { lang: string } translatable values. */
function stringValue(prop: SchemaProperty, raw: unknown, language: string): string {
  if (isTranslatable(prop) && raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    const v = rec[language];
    return typeof v === 'string' ? v : '';
  }
  return typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
}

/** Writes a field value, preserving other languages for translatable fields. */
function withStringValue(prop: SchemaProperty, raw: unknown, language: string, next: string): unknown {
  if (isTranslatable(prop)) {
    const prev = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    return { ...prev, [language]: next };
  }
  return next;
}

function RichTextField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function wrap(before: string, after: string) {
    const el = ref.current;
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const selected = el.value.slice(start, end) || 'text';
    const next = `${el.value.slice(0, start)}${before}${selected}${after}${el.value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }

  function insertLink() {
    const href = window.prompt('Link URL', 'https://');
    if (href) wrap(`<a href="${href}">`, '</a>');
  }

  const toolBtn =
    'rounded border border-gray-200 bg-white p-1 text-gray-600 hover:bg-gray-50 disabled:opacity-50';

  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <div className="flex gap-1">
        <button type="button" className={toolBtn} onClick={() => wrap('<b>', '</b>')} disabled={disabled} aria-label="Bold">
          <Bold size={13} />
        </button>
        <button type="button" className={toolBtn} onClick={() => wrap('<i>', '</i>')} disabled={disabled} aria-label="Italic">
          <Italic size={13} />
        </button>
        <button type="button" className={toolBtn} onClick={insertLink} disabled={disabled} aria-label="Link">
          <Link2 size={13} />
        </button>
      </div>
      <textarea
        ref={ref}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        rows={5}
        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
      />
    </div>
  );
}

interface FieldProps {
  name: string;
  prop: SchemaProperty;
  value: RecordValue;
  onChange: (value: RecordValue) => void;
  language: string;
  mediaAssets?: MediaOption[];
  websiteId?: number;
  pages?: PageOption[];
  categories?: CategoryOption[];
  forms?: FormOption[];
  onMediaUploaded?: (asset: MediaOption) => void;
  disabled?: boolean;
}

// ── REDESIGN v3.3: media + link pickers ─────────────────────────────────────
// Image fields used to be a filename <select> plus a raw "Media ID or URL"
// text box: no preview, no upload, and users had to know numeric IDs.
// Link (button href) fields were bare text inputs where users guessed paths.
// These components keep the SAME stored formats (image = media-id string or
// URL; href = path/URL string) so the preview renderer and saved content are
// untouched — only the editing experience changes.

function filenameOf(url: string): string {
  const last = url.split('/').pop() ?? url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function resolveMediaUrl(current: string, mediaAssets?: MediaOption[]): string {
  if (!current) return '';
  if (/^https?:\/\//.test(current) || current.startsWith('/')) return current;
  return mediaAssets?.find((m) => String(m.id) === current)?.fileUrl ?? '';
}

const pickerBtn =
  'inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';

function ImageField({
  label,
  value: current,
  onSet,
  mediaAssets,
  websiteId,
  onMediaUploaded,
  disabled,
}: {
  label: string;
  value: string;
  onSet: (v: string) => void;
  mediaAssets?: MediaOption[];
  websiteId?: number;
  onMediaUploaded?: (asset: MediaOption) => void;
  disabled?: boolean;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [urlDraft, setUrlDraft] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewUrl = resolveMediaUrl(current, mediaAssets);
  const filtered = useMemo(() => {
    const list = mediaAssets ?? [];
    const q = search.trim().toLowerCase();
    return q ? list.filter((m) => filenameOf(m.fileUrl).toLowerCase().includes(q)) : list;
  }, [mediaAssets, search]);

  async function uploadFile(file: File): Promise<MediaOption | null> {
    if (!websiteId) {
      setError('Upload is available from the website editor.');
      return null;
    }
    setUploading(true);
    setError(null);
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
        return null;
      }
      const asset = { id: body.asset.id, fileUrl: body.asset.fileUrl };
      onMediaUploaded?.(asset);
      return asset;
    } catch {
      setError('Upload failed. Please try again.');
      return null;
    } finally {
      setUploading(false);
    }
  }

  async function handleUpload(file: File | undefined, closeAfter: boolean) {
    if (!file) return;
    const asset = await uploadFile(file);
    if (asset) {
      onSet(String(asset.id));
      if (closeAfter) setPickerOpen(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewUrl}
          alt={label}
          className="h-32 w-full rounded-md border border-gray-200 bg-gray-50 object-cover"
        />
      ) : (
        <div className="flex h-24 flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-gray-300 bg-white text-xs text-gray-400">
          <ImagePlus size={18} />
          <span>{current ? 'Image not found in the media library' : 'No image chosen'}</span>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={pickerBtn} disabled={disabled} onClick={() => { setSearch(''); setUrlDraft(''); setPickerOpen(true); }}>
          <ImagePlus size={13} /> Choose image
        </button>
        {websiteId && (
          <label className={`${pickerBtn} ${disabled || uploading ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`}>
            <Upload size={13} /> {uploading ? 'Uploading…' : 'Upload new'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              className="hidden"
              disabled={disabled || uploading}
              onChange={(e) => { void handleUpload(e.target.files?.[0], false); e.target.value = ''; }}
            />
          </label>
        )}
        {current && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
            disabled={disabled}
            onClick={() => onSet('')}
          >
            <Trash2 size={13} /> Remove
          </button>
        )}
      </div>
      {current && !previewUrl && (
        <p className="text-xs text-amber-600">Stored value “{current}” doesn’t resolve — pick or upload an image.</p>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}

      <Modal isOpen={pickerOpen} onClose={() => setPickerOpen(false)} title={`Choose image — ${label}`} size="lg">
        <div className="space-y-3">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search media…"
              className="h-9 w-full rounded-md border border-gray-300 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">
              {(mediaAssets?.length ?? 0) === 0 ? 'No images in the media library yet — upload one below.' : 'No images match your search.'}
            </p>
          ) : (
            <div className="grid max-h-[45vh] grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
              {filtered.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => { onSet(String(m.id)); setPickerOpen(false); }}
                  className={`group overflow-hidden rounded-md border text-left transition-shadow hover:shadow-md ${current === String(m.id) ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-gray-200'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.fileUrl} alt={filenameOf(m.fileUrl)} className="aspect-square w-full bg-gray-50 object-cover" loading="lazy" />
                  <span className="block truncate px-1.5 py-1 text-[11px] text-gray-600 group-hover:text-indigo-700">{filenameOf(m.fileUrl)}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
            {websiteId && (
              <label className={`${pickerBtn} ${uploading ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`}>
                <Upload size={13} /> {uploading ? 'Uploading…' : 'Upload new photo'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => { void handleUpload(e.target.files?.[0], true); e.target.value = ''; }}
                />
              </label>
            )}
            <span className="text-xs text-gray-300">|</span>
            <input
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder="…or paste an image URL"
              className="h-9 min-w-0 flex-1 rounded-md border border-gray-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              className="inline-flex h-9 items-center rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              disabled={!urlDraft.trim()}
              onClick={() => { onSet(urlDraft.trim()); setPickerOpen(false); }}
            >
              Use URL
            </button>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      </Modal>
    </div>
  );
}

type LinkKind = 'none' | 'page' | 'web' | 'email' | 'phone' | 'anchor' | 'path';

function linkKindOf(v: string): LinkKind {
  if (!v) return 'none';
  if (v.startsWith('mailto:')) return 'email';
  if (v.startsWith('tel:')) return 'phone';
  if (v.startsWith('#')) return 'anchor';
  if (/^https?:\/\//.test(v)) return 'web';
  if (v.startsWith('/')) return 'page';
  return 'path';
}

function pagePathFor(p: PageOption, language: string): string {
  if (p.isHome) return '/';
  const slug = tr(p.slug, language, language);
  return slug ? `/${slug.replace(/^\/+/, '')}` : '/';
}

function LinkField({
  label,
  value: current,
  onSet,
  pages,
  language,
  disabled,
}: {
  label: string;
  value: string;
  onSet: (v: string) => void;
  pages?: PageOption[];
  language: string;
  disabled?: boolean;
}) {
  const [kind, setKind] = useState<LinkKind>(() => linkKindOf(current));
  const kindChanged = (next: LinkKind) => {
    setKind(next);
    if (next === 'none') onSet('');
    else if (next === 'page') onSet(pages?.[0] ? pagePathFor(pages[0], language) : '/');
    else if (next === 'web') onSet('https://');
    else if (next === 'email') onSet('mailto:');
    else if (next === 'phone') onSet('tel:');
    else if (next === 'anchor') onSet('#');
    else onSet(linkKindOf(current) === 'path' ? current : '/');
  };
  const selectClass = 'h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50';
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <select value={kind} disabled={disabled} onChange={(e) => kindChanged(e.target.value as LinkKind)} className={selectClass} aria-label={`${label} type`}>
        <option value="none">No link</option>
        <option value="page">Page on this site</option>
        <option value="web">Web address</option>
        <option value="email">Email</option>
        <option value="phone">Phone</option>
        <option value="anchor">Anchor on this page</option>
        <option value="path">Custom path</option>
      </select>
      {kind === 'page' && pages && pages.length > 0 ? (
        <select value={current} disabled={disabled} onChange={(e) => onSet(e.target.value)} className={selectClass} aria-label={`${label} page`}>
          {pages.map((p) => {
            const path = pagePathFor(p, language);
            return (
              <option key={p.id} value={path}>
                {tr(p.title, language, language) || path}
                {p.isHome ? ' (home)' : ` — ${path}`}
              </option>
            );
          })}
        </select>
      ) : kind === 'page' ? (
        <Input value={current} disabled={disabled} placeholder="/path" onChange={(e) => onSet(e.target.value)} />
      ) : kind === 'web' ? (
        <Input type="url" value={current} disabled={disabled} placeholder="https://example.com" onChange={(e) => onSet(e.target.value)} />
      ) : kind === 'email' ? (
        <Input type="email" value={current.replace(/^mailto:/, '')} disabled={disabled} placeholder="name@example.com" onChange={(e) => onSet(`mailto:${e.target.value}`)} />
      ) : kind === 'phone' ? (
        <Input value={current.replace(/^tel:/, '')} disabled={disabled} placeholder="+1 555 0100" onChange={(e) => onSet(`tel:${e.target.value}`)} />
      ) : kind === 'anchor' ? (
        <Input value={current} disabled={disabled} placeholder="#section-id" onChange={(e) => onSet(e.target.value.startsWith('#') || e.target.value === '' ? e.target.value : `#${e.target.value}`)} />
      ) : kind === 'path' ? (
        <Input value={current} disabled={disabled} placeholder="/custom-path" onChange={(e) => onSet(e.target.value)} />
      ) : null}
    </div>
  );
}

function SchemaField({ name, prop, value, onChange, language, mediaAssets, websiteId, pages, categories, forms, onMediaUploaded, disabled }: FieldProps) {
  const label = labelFor(name, prop);
  const rawVal = value[name];
  const set = (next: unknown) => onChange({ ...value, [name]: next });

  if (prop.type === 'boolean') {
    return (
      <label className="flex cursor-pointer items-center gap-2.5 text-sm">
        <input
          type="checkbox"
          checked={Boolean(rawVal)}
          disabled={disabled}
          onChange={(e) => set(e.target.checked)}
          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
        />
        <span className="font-medium text-gray-700">{label}</span>
      </label>
    );
  }

  if (prop.enum && prop.enum.length > 0) {
    return (
      <div className="flex flex-col gap-1">
        <label className="text-sm font-medium text-gray-700">{label}</label>
        <select
          value={stringValue({ ...prop, 'x-translatable': false }, rawVal, language)}
          disabled={disabled}
          onChange={(e) => set(e.target.value)}
          className="h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50"
        >
          <option value="">—</option>
          {prop.enum.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (prop.type === 'integer' || prop.type === 'number') {
    return (
      <Input
        label={label}
        type="number"
        disabled={disabled}
        value={rawVal == null ? '' : String(rawVal)}
        onChange={(e) => set(e.target.value === '' ? null : Number(e.target.value))}
      />
    );
  }

  if (prop.format === 'richtext') {
    return (
      <RichTextField
        label={label}
        value={stringValue(prop, rawVal, language)}
        disabled={disabled}
        onChange={(v) => set(withStringValue(prop, rawVal, language, v))}
      />
    );
  }

  if (prop.format === 'image') {
    return (
      <ImageField
        label={label}
        value={typeof rawVal === 'string' ? rawVal : ''}
        onSet={set}
        mediaAssets={mediaAssets}
        websiteId={websiteId}
        onMediaUploaded={onMediaUploaded}
        disabled={disabled}
      />
    );
  }

  if (prop.type === 'object') {
    // Nested object (e.g. a button: { label, href }).
    const obj = (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal) ? rawVal : {}) as RecordValue;
    return (
      <fieldset className="rounded-md border border-gray-200 px-3 py-3">
        <legend className="px-1 text-sm font-medium text-gray-700">{label}</legend>
        <div className="flex flex-col gap-3">
          {Object.entries(prop.properties ?? {}).map(([subKey, subProp]) => (
            <SchemaField
              key={subKey}
              name={subKey}
              prop={subProp}
              value={obj}
              language={language}
              mediaAssets={mediaAssets}
              websiteId={websiteId}
              pages={pages}
              categories={categories}
              forms={forms}
              onMediaUploaded={onMediaUploaded}
              disabled={disabled}
              onChange={(nextObj) => set(nextObj)}
            />
          ))}
          {Object.keys(prop.properties ?? {}).length === 0 && (
            <p className="text-xs text-gray-400">No editable sub-fields.</p>
          )}
        </div>
      </fieldset>
    );
  }

  if (prop.type === 'array') {
    const items = Array.isArray(rawVal) ? (rawVal as RecordValue[]) : [];
    const itemProps = prop.items?.properties;
    const updateItem = (index: number, nextItem: RecordValue) =>
      set(items.map((it, i) => (i === index ? nextItem : it)));
    return (
      <fieldset className="rounded-md border border-gray-200 px-3 py-3">
        <legend className="px-1 text-sm font-medium text-gray-700">{label}</legend>
        <div className="flex flex-col gap-3">
          {items.map((item, i) => (
            <div key={i} className="rounded-md bg-gray-50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  {label} {i + 1}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => set(items.filter((_, j) => j !== i))}
                  className="rounded p-1 text-gray-400 hover:text-red-500 disabled:opacity-50"
                  aria-label={`Remove ${label} ${i + 1}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {itemProps ? (
                <div className="flex flex-col gap-3">
                  {Object.entries(itemProps).map(([subKey, subProp]) => (
                    <SchemaField
                      key={subKey}
                      name={subKey}
                      prop={subProp}
                      value={item}
                      language={language}
                      mediaAssets={mediaAssets}
                      websiteId={websiteId}
                      pages={pages}
                      categories={categories}
                      forms={forms}
                      onMediaUploaded={onMediaUploaded}
                      disabled={disabled}
                      onChange={(nextItem) => updateItem(i, nextItem)}
                    />
                  ))}
                </div>
              ) : (
                <Input
                  value={typeof item === 'string' ? item : String((item as RecordValue)?.value ?? '')}
                  disabled={disabled}
                  onChange={(e) =>
                    set(items.map((it, j) => (j === i ? (e.target.value as unknown as RecordValue) : it)))
                  }
                />
              )}
            </div>
          ))}
          <button
            type="button"
            disabled={disabled}
            onClick={() => set([...items, {}])}
            className="inline-flex items-center gap-1 self-start rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <Plus size={13} /> Add {label}
          </button>
        </div>
      </fieldset>
    );
  }

  if (name === 'categoryId') {
    const currentCat = typeof rawVal === 'string' ? rawVal : rawVal == null ? '' : String(rawVal);
    return (
      <div className="flex flex-col gap-1">
        <label className="text-sm font-medium text-gray-700">{label}</label>
        <select
          value={currentCat}
          disabled={disabled}
          onChange={(e) => set(e.target.value)}
          className="h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50"
        >
          <option value="">All categories</option>
          {(categories ?? []).map((cat) => (
            <option key={cat.id} value={String(cat.id)}>
              {tr(cat.label, language, language) || `Category #${cat.id}`}
            </option>
          ))}
        </select>
        <p className="text-xs text-gray-400">Categories are managed in Blog. “All categories” shows every post.</p>
      </div>
    );
  }

  if (name === 'formId') {
    const currentForm = typeof rawVal === 'string' ? rawVal : rawVal == null ? '' : String(rawVal);
    return (
      <div className="flex flex-col gap-1">
        <label className="text-sm font-medium text-gray-700">{label}</label>
        <select
          value={currentForm}
          disabled={disabled}
          onChange={(e) => set(e.target.value)}
          className="h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50"
        >
          <option value="">No form selected</option>
          {(forms ?? []).map((f) => (
            <option key={f.id} value={String(f.id)}>
              {f.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-gray-400">Forms are created in the Forms module.</p>
      </div>
    );
  }

  if (prop.format === 'url' && (name === 'href' || name === 'link')) {
    return (
      <LinkField
        label={label}
        value={typeof rawVal === 'string' ? rawVal : ''}
        onSet={set}
        pages={pages}
        language={language}
        disabled={disabled}
      />
    );
  }

  // Default: string (translatable unless format is url/color/image or x-translatable is false)
  return (
    <Input
      label={label}
      type={prop.format === 'url' ? 'url' : prop.format === 'color' ? 'color' : 'text'}
      disabled={disabled}
      value={stringValue(prop, rawVal, language)}
      onChange={(e) => set(withStringValue(prop, rawVal, language, e.target.value))}
    />
  );
}

export function SectionEditor({ schema, value, onChange, language, sectionTypeKey, mediaAssets, websiteId, pages, categories, forms, onMediaUploaded, disabled }: SectionEditorProps) {
  const entries = Object.entries(schema.properties ?? {});
  const heroAlign = sectionTypeKey === 'hero' && typeof value.align === 'string' ? value.align : '';
  // v5.0 layout controls — stored as extra content.* keys (the server
  // validator only checks declared schema fields, so they are kept).
  // Empty = Auto = follow the Theme setting / the design variant default.
  const sectionWidth = typeof value.width === 'string' ? value.width : '';
  const heroMediaSide = sectionTypeKey === 'hero' && typeof value.mediaSide === 'string' ? value.mediaSide : '';
  const headerMenuPos = sectionTypeKey === 'header' && typeof value.menuPosition === 'string' ? value.menuPosition : '';
  const headerSticky = sectionTypeKey === 'header' && typeof value.sticky === 'boolean' ? String(value.sticky) : '';
  // v5.0 section background: preset token, or a custom #rrggbb hex.
  const bgValue = typeof value.backgroundColor === 'string' ? value.backgroundColor : '';
  const bgIsPreset = (BACKGROUND_PRESETS as readonly { value: string }[]).some((p) => p.value === bgValue);
  const bgPresetValue = bgIsPreset ? bgValue : bgValue ? '__custom' : '';
  const bgCustomHex = /^#[0-9a-fA-F]{6}$/.test(bgValue) ? bgValue : '#f1f5f9';
  const textColorValue = typeof value.textColor === 'string' ? value.textColor : '';
  // v7.0 design extras (content.* keys, like width/background above).
  const padY = typeof value.paddingY === 'string' ? value.paddingY : '';
  const anim = typeof value.animation === 'string' ? value.animation : '';
  const bgImage = typeof value.backgroundImage === 'string' ? value.backgroundImage : '';
  const bgOverlay = typeof value.bgOverlay === 'string' ? value.bgOverlay : '';
  const divider = typeof value.divider === 'string' ? value.divider : '';
  const secRadius = typeof value.borderRadius === 'string' ? value.borderRadius : '';
  const hideM = value.hideOnMobile === true;
  const hideD = value.hideOnDesktop === true;
  const customCss = typeof value.customCss === 'string' ? value.customCss : '';
  const heroParallax = value.parallax === true;
  const annText = typeof value.announcementText === 'string' ? value.announcementText : '';
  const annHref = typeof value.announcementHref === 'string' ? value.announcementHref : '';
  const annLabel = typeof value.announcementLinkLabel === 'string' ? value.announcementLinkLabel : '';
  const setExtra = (key: string, val: string | boolean | undefined) => {
    const next = { ...value };
    if (val === '' || val === undefined) delete next[key];
    else next[key] = val;
    onChange(next);
  };
  const selectCls = 'h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50';

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <p className="text-xs font-medium uppercase tracking-wider text-gray-400">
        Content ({language})
      </p>

      {entries.map(([key, prop]) => (
        <SchemaField
          key={key}
          name={key}
          prop={prop}
          value={value}
          onChange={onChange}
          language={language}
          mediaAssets={mediaAssets}
          websiteId={websiteId}
          pages={pages}
          categories={categories}
          forms={forms}
          onMediaUploaded={onMediaUploaded}
          disabled={disabled}
        />
      ))}

      {/* v5.0: section width for EVERY section — boxed container, wider
          container, or full width edge-to-edge, for this section only. */}
      <div className="flex flex-col gap-1 border-t border-gray-100 pt-3">
        <label className="text-sm font-medium text-gray-700">Section width</label>
        <select value={sectionWidth} disabled={disabled} onChange={(e) => setExtra('width', e.target.value)} className={selectCls}>
          <option value="">Auto — theme setting</option>
          <option value="boxed">Boxed container (1200px)</option>
          <option value="wide">Wide container (1400px)</option>
          <option value="full">Full width</option>
        </select>
        <p className="text-xs text-gray-400">Overrides Theme → Layout width for this section only.</p>
      </div>

      {/* v5.0: how to manage section background colours — pick a preset
          (follows the theme colours) or Custom for any hex colour, then
          optionally force dark/light text. Stored as content.backgroundColor
          / content.textColor; applies to every wrapped section type
          (hero centered/split, about, services, gallery, testimonials,
          team, FAQ, contact, blog, embed). Header/footer/CTA-banner keep
          their own theme backgrounds. */}
      <div className="flex flex-col gap-1 border-t border-gray-100 pt-3">
        <label className="text-sm font-medium text-gray-700">Section background colour</label>
        <select
          value={bgPresetValue}
          disabled={disabled}
          onChange={(e) => {
            if (e.target.value === '__custom') setExtra('backgroundColor', bgCustomHex);
            else setExtra('backgroundColor', e.target.value);
          }}
          className={selectCls}
        >
          {BACKGROUND_PRESETS.map((p) => (
            <option key={p.value || 'none'} value={p.value}>{p.label}</option>
          ))}
          <option value="__custom">Custom colour…</option>
        </select>
        {bgPresetValue === '__custom' && (
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={bgCustomHex}
              disabled={disabled}
              onChange={(e) => setExtra('backgroundColor', e.target.value)}
              className="h-9 w-12 cursor-pointer rounded border border-gray-300"
              aria-label="Custom section background colour"
            />
            <input
              type="text"
              value={bgValue}
              disabled={disabled}
              onChange={(e) => setExtra('backgroundColor', e.target.value)}
              placeholder="#f1f5f9"
              className="h-9 w-full rounded-md border border-gray-300 px-3 font-mono text-sm disabled:opacity-50"
            />
          </div>
        )}
        <label className="mt-1 text-sm font-medium text-gray-700">Text on this background</label>
        <select value={textColorValue} disabled={disabled} onChange={(e) => setExtra('textColor', e.target.value)} className={selectCls}>
          <option value="">Auto — readable on the background</option>
          <option value="dark">Dark text</option>
          <option value="light">White text</option>
        </select>
        <p className="text-xs text-gray-400">
          Preset colours follow your Theme colours, so they restyle everywhere when the theme changes.
        </p>
      </div>

      {/* v7.0 design toolkit for EVERY section: spacing, scroll animation,
          background image + overlay, wave divider, corner radius, hide on
          mobile/desktop, and raw per-section CSS declarations. Stored as
          content.* extras (validator keeps them). */}
      <div className="flex flex-col gap-3 border-t border-gray-100 pt-3">
        <p className="text-sm font-medium text-gray-700">Design</p>
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Section spacing (top &amp; bottom)</label>
          <select value={padY} disabled={disabled} onChange={(e) => setExtra('paddingY', e.target.value)} className={selectCls}>
            <option value="">Default (44px)</option>
            <option value="none">None (0px)</option>
            <option value="sm">Small (24px)</option>
            <option value="md">Medium (44px)</option>
            <option value="lg">Large (72px)</option>
            <option value="xl">Extra large (112px)</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Scroll animation</label>
          <select value={anim} disabled={disabled} onChange={(e) => setExtra('animation', e.target.value)} className={selectCls}>
            <option value="">None</option>
            <option value="fade-up">Fade up</option>
            <option value="fade-in">Fade in</option>
            <option value="slide-left">Slide from left</option>
            <option value="slide-right">Slide from right</option>
            <option value="zoom-in">Zoom in</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Background image (URL or media ID)</label>
          <input type="text" value={bgImage} disabled={disabled} onChange={(e) => setExtra('backgroundImage', e.target.value || undefined)} placeholder="https://… or media id — blank = none" className="h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50" />
          <label className="mt-1 text-sm font-medium text-gray-700">Dark overlay over background image</label>
          <select value={bgOverlay} disabled={disabled} onChange={(e) => setExtra('bgOverlay', e.target.value)} className={selectCls}>
            <option value="">None</option>
            <option value="20">Light (20%)</option>
            <option value="40">Medium (40% — white text stays readable)</option>
            <option value="60">Strong (60%)</option>
            <option value="80">Very strong (80%)</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Bottom divider</label>
            <select value={divider} disabled={disabled} onChange={(e) => setExtra('divider', e.target.value)} className={selectCls}>
              <option value="">None</option>
              <option value="wave">Wave</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Corner radius</label>
            <select value={secRadius} disabled={disabled} onChange={(e) => setExtra('borderRadius', e.target.value)} className={selectCls}>
              <option value="">None</option>
              <option value="sm">Small</option>
              <option value="md">Medium</option>
              <option value="lg">Large</option>
              <option value="full">Pill</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-700">
            <input type="checkbox" checked={hideM} disabled={disabled} onChange={(e) => setExtra('hideOnMobile', e.target.checked || undefined)} className="h-4 w-4 rounded text-indigo-600" />
            Hide on mobile
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-700">
            <input type="checkbox" checked={hideD} disabled={disabled} onChange={(e) => setExtra('hideOnDesktop', e.target.checked || undefined)} className="h-4 w-4 rounded text-indigo-600" />
            Hide on desktop
          </label>
          {sectionTypeKey === 'hero' && (
            <label className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-700">
              <input type="checkbox" checked={heroParallax} disabled={disabled} onChange={(e) => setExtra('parallax', e.target.checked || undefined)} className="h-4 w-4 rounded text-indigo-600" />
              Parallax background
            </label>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Custom CSS for this section (advanced)</label>
          <textarea value={customCss} disabled={disabled} onChange={(e) => setExtra('customCss', e.target.value || undefined)} rows={3} placeholder="Declarations only, e.g. border-top:3px solid #2563eb;" className="rounded-md border border-gray-300 px-3 py-2 font-mono text-xs disabled:opacity-50" />
          <p className="text-xs text-gray-400">Applied to this section only, as declarations (not full CSS rules). Leave blank unless you know CSS.</p>
        </div>
      </div>

      {/* v7.0: announcement bar above the header (header sections only). */}
      {sectionTypeKey === 'header' && (
        <div className="flex flex-col gap-2 border-t border-gray-100 pt-3">
          <p className="text-sm font-medium text-gray-700">Announcement bar</p>
          <input type="text" value={annText} disabled={disabled} onChange={(e) => setExtra('announcementText', e.target.value || undefined)} placeholder="Bar text (blank = hidden), e.g. Free shipping this week" className="h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50" />
          <div className="grid grid-cols-2 gap-2">
            <input type="text" value={annHref} disabled={disabled} onChange={(e) => setExtra('announcementHref', e.target.value || undefined)} placeholder="Link (optional)" className="h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50" />
            <input type="text" value={annLabel} disabled={disabled} onChange={(e) => setExtra('announcementLinkLabel', e.target.value || undefined)} placeholder="Link label (optional)" className="h-10 rounded-md border border-gray-300 px-3 text-sm disabled:opacity-50" />
          </div>
        </div>
      )}

      {/* REDESIGN v4.2: hero alignment — stored as content.align. */}
      {sectionTypeKey === 'hero' && (
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Position (heading &amp; buttons)</label>
          <select
            value={heroAlign}
            disabled={disabled}
            onChange={(e) => setExtra('align', e.target.value)}
            className={selectCls}
          >
            <option value="">Auto — by hero design</option>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
          <p className="text-xs text-gray-400">
            Shifts the heading, subheading and buttons left, center or right. Auto keeps your chosen hero design&apos;s default position.
          </p>
        </div>
      )}

      {/* v5.0: hero image side — image LEFT / RIGHT / background photo /
          on top. Works with every hero variant incl. old 'split'. */}
      {sectionTypeKey === 'hero' && (
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Image position</label>
          <select value={heroMediaSide} disabled={disabled} onChange={(e) => setExtra('mediaSide', e.target.value)} className={selectCls}>
            <option value="">Auto — by hero design</option>
            <option value="left">Image left, text &amp; buttons right</option>
            <option value="right">Text &amp; buttons left, image right</option>
            <option value="background">Full-width background photo</option>
            <option value="top">Image on top / below text</option>
          </select>
          <p className="text-xs text-gray-400">
            Tip: pick Width = Full width together with Image left/right for an edge-to-edge split hero.
          </p>
        </div>
      )}

      {/* v5.0: header menu position + sticky on/off for this header. */}
      {sectionTypeKey === 'header' && (
        <>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Menu position</label>
            <select value={headerMenuPos} disabled={disabled} onChange={(e) => setExtra('menuPosition', e.target.value)} className={selectCls}>
              <option value="">Auto — theme setting</option>
              <option value="right">Menu right (logo left)</option>
              <option value="left">Menu left (logo right)</option>
              <option value="center">Centered menu</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Sticky header</label>
            <select
              value={headerSticky}
              disabled={disabled}
              onChange={(e) => setExtra('sticky', e.target.value === '' ? undefined : e.target.value === 'true')}
              className={selectCls}
            >
              <option value="">Auto — theme setting</option>
              <option value="true">Sticky (always visible)</option>
              <option value="false">Not sticky</option>
            </select>
          </div>
        </>
      )}

      {entries.length === 0 && (
        <p className="text-sm text-gray-400">This section type has no editable fields.</p>
      )}
    </div>
  );
}
