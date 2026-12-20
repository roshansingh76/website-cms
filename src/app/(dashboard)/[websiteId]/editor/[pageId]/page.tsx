'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { DeviceToggle, type DeviceSize } from '@/components/editor/DeviceToggle';
import { SectionPanel, type SectionItem } from '@/components/editor/SectionPanel';
import { LivePreviewDraft, type DraftMenuItem, type DraftPost, type DraftLocation, type DraftForm } from '@/components/editor/LivePreviewDraft';
import { getMenu } from '@/actions/navigation';
import { MenuLocation } from '@/types';
import { listPosts, listCategories } from '@/actions/blog';
import { listForms } from '@/actions/forms';
import { listLocations } from '@/actions/contact';
import { getTheme } from '@/actions/theme';
import type { SectionSchema, MediaOption, PageOption, CategoryOption, FormOption } from '@/components/editor/SectionEditor';
import dynamic from 'next/dynamic';

// v7.1: the section editor (~43KB) is only needed once a section is
// selected, so code-split it out of the editor's initial bundle — the
// editor shell + preview paint first, the panel streams in after.
const SectionEditor = dynamic(
  () => import('@/components/editor/SectionEditor').then((m) => m.SectionEditor),
  { ssr: false, loading: () => <div className="p-4 text-sm text-slate-500">Loading section editor…</div> },
);
import {
  listSections,
  listSectionTypes,
  createSection,
  updateSection,
  deleteSection,
  duplicateSection,
  reorderSections,
  toggleSectionVisibility,
  saveSection,
  listSavedSections,
  applySavedSection,
  detachSection,
} from '@/actions/sections';
import { listSectionIndex } from '@/actions/sections';
import { getWebsite } from '@/actions/websites';
import { getPage, listPages, acquirePageLock, heartbeatPageLock, releasePageLock, getPageLock } from '@/actions/pages';
import { listMediaAssets } from '@/actions/media';
import { Undo2, Redo2, Save, Unlink } from 'lucide-react';

interface EditorPageProps {
  params: Promise<{ websiteId: string; pageId: string }>;
}

interface SectionTypeRow {
  key: string;
  name: string;
  variants: string[];
  contentSchema: SectionSchema;
}

interface SavedRow {
  id: number;
  name: string;
  sectionTypeKey: string;
}

const EMPTY_SCHEMA: SectionSchema = { type: 'object', properties: {} };
const DEVICE_WIDTHS: Record<DeviceSize, string> = {
  desktop: '100%',
  tablet: '768px',
  mobile: '390px',
};

/** Minimal starting content so a new section passes the server's schema validation. */
function defaultContent(type: SectionTypeRow, language: string): Record<string, unknown> {
  const schema = type.contentSchema as SectionSchema & { required?: string[] };
  const content: Record<string, unknown> = {};
  for (const field of schema.required ?? []) {
    const prop = schema.properties?.[field];
    if (prop?.type === 'boolean') content[field] = false;
    else if (prop?.type === 'integer' || prop?.type === 'number') content[field] = 1;
    else if (prop?.type === 'array') content[field] = [];
    else if (prop?.type === 'object') content[field] = {};
    else content[field] = { [language]: `New ${type.name}` };
  }
  return content;
}

export default function EditorPage({ params }: EditorPageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [pageId, setPageId] = useState<number | null>(null);
  const [device, setDevice] = useState<DeviceSize>('desktop');
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [contents, setContents] = useState<Record<number, Record<string, unknown>>>({});
  const [selectedId, setSelectedId] = useState<number | undefined>();
  const [sectionTypes, setSectionTypes] = useState<SectionTypeRow[]>([]);
  const [savedSections, setSavedSections] = useState<SavedRow[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaOption[]>([]);
  // REDESIGN v3.3: pages offered by link fields in the section editor.
  const [pageOptions, setPageOptions] = useState<PageOption[]>([]);
  // REDESIGN v3.5: real menus/posts/categories/forms/locations for the
  // draft preview (header/footer links, socials, blog cards) and pickers.
  const [headerMenuItems, setHeaderMenuItems] = useState<DraftMenuItem[]>([]);
  const [footerMenuItems, setFooterMenuItems] = useState<DraftMenuItem[]>([]);
  const [draftPosts, setDraftPosts] = useState<DraftPost[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<CategoryOption[]>([]);
  const [formOptions, setFormOptions] = useState<FormOption[]>([]);
  // v5.0: full form definitions (fields + success message) so Contact
  // sections render the real form in the draft preview.
  const [draftForms, setDraftForms] = useState<DraftForm[]>([]);
  const [draftLocations, setDraftLocations] = useState<DraftLocation[]>([]);
  const [sectionIndex, setSectionIndex] = useState<Array<{ id: number; pageId: number; sectionTypeKey: string }>>([]);
  const [siteName, setSiteName] = useState('Website');
  // REDESIGN v3.6: website logo media IDs from getWebsite, resolved against
  // mediaAssets and passed to the draft preview header (light preferred).
  const [siteLogoIds, setSiteLogoIds] = useState<{ light: number | null; dark: number | null }>({ light: null, dark: null });
  const [siteTheme, setSiteTheme] = useState<{ primaryColor?: string; secondaryColor?: string; accentColor?: string; buttonStyle?: string; headingFont?: string; bodyFont?: string; customCss?: string | null; layoutWidth?: string; headerLayout?: string; headerSticky?: boolean; footerLayout?: string } | null>(null);
  const [languages, setLanguages] = useState<string[]>(['en']);
  const [language, setLanguage] = useState('en');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState<string | null>(null);
  const [past, setPast] = useState<Record<string, unknown>[]>([]);
  const [future, setFuture] = useState<Record<string, unknown>[]>([]);
  const lastPushRef = useRef(0);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // REDESIGN v3: the mount effect's cleanup captured the FIRST render's
  // pageId (null), so the edit lock was NEVER released on leaving the
  // editor — the next visit showed "another user is editing". A ref
  // always holds the current pageId for cleanup/pagehide release.
  const pageIdRef = useRef<number | null>(null);

  // v7.1: previewNonce/refreshPreview removed. The nonce was never read by
  // the preview (which derives purely from contents/sections state),
  // yet every bump re-rendered the whole editor — including after every
  // autosave. Local state already IS the live preview.


  const loadSections = useCallback(async (pId: number) => {
    const result = await listSections(pId);
    if (!result.success || !result.data) {
      setError(result.success ? null : result.error);
      return;
    }
    const rows = result.data as unknown as Array<{
      id: number; sectionTypeKey: string; variant: string; visible: boolean; order: number;
      content: unknown; savedSectionId: number | null; unsupported: boolean;
    }>;
    setSections(rows.map((s) => ({
      id: s.id, sectionTypeKey: s.sectionTypeKey, variant: s.variant, visible: s.visible, order: s.order,
      savedSectionId: s.savedSectionId, unsupported: s.unsupported,
    })));
    setContents(Object.fromEntries(rows.map((s) => [s.id, (s.content ?? {}) as Record<string, unknown>])));
  }, []);

  // v7.1: stable preview props (useMemo). Previously these were rebuilt
  // inline on every render, so the memoized preview re-rendered on ANY
  // editor state change (save indicator, undo stacks, …). Now the preview
  // only re-renders when the content it actually shows changes.
  const previewItems = useMemo(
    () => sections.filter((s) => s.visible).map((s) => ({ id: s.id, type: s.sectionTypeKey, variant: s.variant, content: contents[s.id] ?? {} })),
    [sections, contents],
  );
  const previewMenus = useMemo(() => ({ header: headerMenuItems, footer: footerMenuItems }), [headerMenuItems, footerMenuItems]);
  const previewMediaById = useMemo(() => Object.fromEntries(mediaAssets.map((x) => [String(x.id), x.fileUrl])), [mediaAssets]);
  const previewLogoUrl = useMemo(
    () => mediaAssets.find((m) => m.id === siteLogoIds.light)?.fileUrl ?? mediaAssets.find((m) => m.id === siteLogoIds.dark)?.fileUrl ?? null,
    [mediaAssets, siteLogoIds],
  );
  const handleNavigatePage = useCallback((id: number) => { setPageId(id); pageIdRef.current = id; }, []);

  useEffect(() => {
    let cancelled = false;
    params.then(async ({ websiteId: wId, pageId: pId }) => {
      const wid = parsePositiveSafeInteger(wId);
      const pid = parsePositiveSafeInteger(pId);
      setWebsiteId(wid);
      setPageId(pid);
      pageIdRef.current = pid;
      if (!wid || !pid || cancelled) return;

      // REDESIGN v3: every loader is individually guarded — one failing
      // (e.g. theme for an Editor without theme VIEW) must not abort the
      // whole editor load via Promise.all rejection.
      const [typesResult, savedResult, websiteResult, mediaResult, themeResult, pagesResult, headerMenuResult, footerMenuResult, postsResult, categoriesResult, formsResult, locationsResult, sectionIndexResult] = await Promise.all([
        listSectionTypes().catch(() => null),
        listSavedSections(wid).catch(() => null),
        getWebsite(wid).catch(() => null),
        listMediaAssets(wid).catch(() => null),
        getTheme(wid).catch(() => null),
        listPages(wid).catch(() => null),
        getMenu(wid, MenuLocation.HEADER).catch(() => null),
        getMenu(wid, MenuLocation.FOOTER).catch(() => null),
        listPosts(wid).catch(() => null),
        listCategories(wid).catch(() => null),
        listForms(wid).catch(() => null),
        listLocations(wid).catch(() => null),
        listSectionIndex(wid).catch(() => null),
      ]);
      if (cancelled) return;
      if (typesResult?.success && typesResult.data) {
        setSectionTypes((typesResult.data as unknown as SectionTypeRow[]).map((t) => ({
          key: t.key,
          name: t.name,
          variants: Array.isArray(t.variants) ? t.variants : ['default'],
          contentSchema: (t.contentSchema ?? EMPTY_SCHEMA) as SectionSchema,
        })));
      }
      if (savedResult?.success && savedResult.data) {
        setSavedSections(savedResult.data as unknown as SavedRow[]);
      }
      if (websiteResult?.success && websiteResult.data) {
        const site = websiteResult.data as unknown as { languages?: unknown; defaultLanguage?: string; name?: string; logoLightId?: number | null; logoDarkId?: number | null };
        if (site.name) setSiteName(site.name);
        setSiteLogoIds({ light: site.logoLightId ?? null, dark: site.logoDarkId ?? null });
        const langs = Array.isArray(site.languages) ? (site.languages as string[]) : ['en'];
        setLanguages(langs.length ? langs : ['en']);
        setLanguage(site.defaultLanguage ?? langs[0] ?? 'en');
      }
      if (mediaResult?.success && mediaResult.data) {
        setMediaAssets((mediaResult.data as unknown as MediaOption[]).map((m) => ({ id: m.id, fileUrl: m.fileUrl })));
      }
      if (themeResult?.success && themeResult.data) {
        setSiteTheme(themeResult.data as typeof siteTheme);
      }
      if (headerMenuResult?.success && headerMenuResult.data) {
        setHeaderMenuItems(headerMenuResult.data.items as unknown as DraftMenuItem[]);
      }
      if (footerMenuResult?.success && footerMenuResult.data) {
        setFooterMenuItems(footerMenuResult.data.items as unknown as DraftMenuItem[]);
      }
      if (sectionIndexResult?.success && sectionIndexResult.data) {
        setSectionIndex(sectionIndexResult.data as Array<{ id: number; pageId: number; sectionTypeKey: string }>);
      }
      if (postsResult?.success && postsResult.data) {
        setDraftPosts(
          (postsResult.data as unknown as Array<{
            id: number;
            title: unknown;
            excerpt?: unknown;
            body?: unknown;
            slug?: unknown;
            featuredImageId?: number | null;
            publishedAt?: string | Date | null;
            status?: string | null;
            author?: { name?: string } | null;
            categories?: Array<{ categoryId?: number; category?: { id: number } }>;
          }>).map((p) => ({
            id: p.id,
            title: p.title,
            excerpt: p.excerpt,
            // v5.0: body + author so draft "Read more" opens a real post view.
            body: p.body,
            author: p.author ?? null,
            slug: p.slug,
            featuredImageId: p.featuredImageId ?? null,
            // v3.7: stringify dates/objects so the draft blog cards can render
            // the published date (server-action Dates arrive as strings or Dates).
            publishedAt: p.publishedAt ? new Date(p.publishedAt).toISOString() : null,
            status: p.status ?? null,
            categoryIds: (p.categories ?? [])
              .map((pc) => pc.categoryId ?? pc.category?.id)
              .filter((v): v is number => typeof v === 'number'),
          })),
        );
      }
      if (categoriesResult?.success && categoriesResult.data) {
        setCategoryOptions(
          (categoriesResult.data as unknown as Array<{ id: number; name: unknown }>).map((c) => ({
            id: c.id,
            label: c.name,
          })),
        );
      }
      if (formsResult?.success && formsResult.data) {
        setFormOptions(
          (formsResult.data as unknown as Array<{ id: number; name: string }>).map((f) => ({
            id: f.id,
            label: f.name,
          })),
        );
        // v5.0: full definitions for the draft preview contact form.
        setDraftForms(
          (formsResult.data as unknown as Array<{
            id: number; name: string;
            fields?: DraftForm['fields'];
            successMessage?: unknown;
          }>).map((f) => ({
            id: f.id,
            name: f.name,
            fields: Array.isArray(f.fields) ? f.fields : [],
            successMessage: f.successMessage,
          })),
        );
      }
      if (locationsResult?.success && locationsResult.data) {
        setDraftLocations(locationsResult.data as unknown as DraftLocation[]);
      }
      if (pagesResult?.success && pagesResult.data) {
        setPageOptions(
          (pagesResult.data as unknown as PageOption[]).map((p) => ({
            id: p.id,
            title: p.title,
            slug: p.slug,
            isHome: Boolean((p as { isHome?: boolean }).isHome),
          })),
        );
      }

      // Edit lock (F4.6): 15-minute inactivity expiry, heartbeated while editing.
      const lockResult = await acquirePageLock(pid);
      if (cancelled) return;
      if (!lockResult.success) {
        const existing = await getPageLock(pid);
        // REDESIGN v3: if the live lock is actually ours (e.g. previous
        // tab/session of the same user), keep editing instead of
        // declaring the editor read-only.
        const lockedByMe = existing.success && Boolean(existing.data?.lockedByMe);
        if (!lockedByMe) {
          const holder = existing.success && existing.data ? existing.data.userName : 'another user';
          setReadOnly(holder);
        }
      }
      await loadSections(pid);
    });
    return () => {
      cancelled = true;
      const pidToRelease = pageIdRef.current;
      if (pidToRelease) void releasePageLock(pidToRelease);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // REDESIGN v3: release the edit lock when the tab is closed/hidden,
  // not only on in-app navigation.
  useEffect(() => {
    const onHide = () => {
      const pid = pageIdRef.current;
      if (pid) void releasePageLock(pid);
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  // Heartbeat the edit lock every 5 minutes while we hold it.
  useEffect(() => {
    if (!pageId || readOnly) return;
    const timer = setInterval(() => {
      void heartbeatPageLock(pageId);
    }, 5 * 60_000);
    return () => clearInterval(timer);
  }, [pageId, readOnly]);

  const selectedSection = sections.find((s) => s.id === selectedId);
  const selectedType = sectionTypes.find((t) => t.key === selectedSection?.sectionTypeKey);
  const selectedContent = selectedId ? (contents[selectedId] ?? {}) : {};

  function pushHistory(previous: Record<string, unknown>) {
    const now = Date.now();
    if (now - lastPushRef.current < 600) return; // coalesce rapid typing
    lastPushRef.current = now;
    setPast((p) => [...p.slice(-49), previous]);
    setFuture([]);
  }

  function scheduleAutosave(id: number, content: Record<string, unknown>) {
    setSaveState('saving');
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(async () => {
      const result = await updateSection(id, { content });
      if (result.success) {
        setSaveState('saved');
        setError(null);
              } else {
        setSaveState('error');
        setError(result.error);
      }
    }, 800);
  }

  function handleContentChange(next: Record<string, unknown>) {
    if (!selectedId || readOnly) return;
    pushHistory(selectedContent);
    setContents((prev) => ({ ...prev, [selectedId]: next }));
    scheduleAutosave(selectedId, next);
  }

  async function applyContent(content: Record<string, unknown>) {
    if (!selectedId) return;
    setContents((prev) => ({ ...prev, [selectedId]: content }));
    const result = await updateSection(selectedId, { content });
    setSaveState(result.success ? 'saved' : 'error');
    if (!result.success) setError(result.error);
      }

  function handleUndo() {
    const previous = past[past.length - 1];
    if (!previous || readOnly) return;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [...f, selectedContent]);
    void applyContent(previous);
  }

  function handleRedo() {
    const next = future[future.length - 1];
    if (!next || readOnly) return;
    setFuture((f) => f.slice(0, -1));
    setPast((p) => [...p, selectedContent]);
    void applyContent(next);
  }

  // v7.2 keyboard shortcuts (additive; toolbar buttons unchanged):
  // ⌘S save section now · ⌘Z undo · ⌘⇧Z/⌘Y redo (only outside text fields,
  // so native text editing undo keeps working while typing).
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        if (!selectedId || readOnly) return;
        if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
        setSaveState('saving');
        const result = await updateSection(selectedId, { content: selectedContent });
        if (result.success) { setSaveState('saved'); setError(null); }
        else { setSaveState('error'); setError(result.error); }
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (typing) return;
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); handleUndo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); handleRedo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedContent, readOnly, past, future]);

  async function handleReorder(ids: number[]) {
    if (!pageId || readOnly) return;
    setSections((prev) =>
      ids.map((id, i) => {
        const s = prev.find((x) => x.id === id)!;
        return { ...s, order: i };
      }),
    );
    const result = await reorderSections(pageId, ids);
    if (!result.success) {
      // REDESIGN v4.1: revert the optimistic order so the panel/preview never
      // show a position that was not actually saved.
      setError(result.error);
      await loadSections(pageId);
    } else {
      setSaveState('saved');
          }
  }

  async function handleDelete(id: number) {
    if (readOnly) return;
    if (!confirm('Delete this section?')) return;
    const result = await deleteSection(id);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setSections((prev) => prev.filter((s) => s.id !== id));
    if (selectedId === id) setSelectedId(undefined);
      }

  async function handleToggleVisibility(id: number) {
    if (readOnly) return;
    const result = await toggleSectionVisibility(id);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setSections((prev) => prev.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s)));
      }

  async function handleDuplicate(id: number) {
    if (!pageId || readOnly) return;
    const result = await duplicateSection(id);
    if (!result.success) {
      setError(result.error);
      return;
    }
    await loadSections(pageId);
    if (result.data) setSelectedId((result.data as unknown as { id: number }).id);
      }

  async function handleAddType(type: SectionTypeRow) {
    if (!pageId || readOnly) return;
    setShowAddMenu(false);
    const result = await createSection(pageId, {
      sectionTypeKey: type.key,
      variant: type.variants[0] ?? 'default',
      order: sections.length,
      content: defaultContent(type, language),
      visible: true,
    });
    if (!result.success) {
      setError(result.error);
      return;
    }
    await loadSections(pageId);
    if (result.data) setSelectedId((result.data as unknown as { id: number }).id);
      }

  async function handleApplySaved(savedId: number) {
    if (!pageId || readOnly) return;
    setShowAddMenu(false);
    const result = await applySavedSection(pageId, savedId);
    if (!result.success) {
      setError(result.error);
      return;
    }
    await loadSections(pageId);
    if (result.data) setSelectedId((result.data as unknown as { id: number }).id);
      }

  async function handleVariantChange(variant: string) {
    if (!selectedId || readOnly) return;
    setSections((prev) => prev.map((s) => (s.id === selectedId ? { ...s, variant } : s)));
    const result = await updateSection(selectedId, { variant });
    if (!result.success) setError(result.error);
    else { /* preview already reflects local state */ }
  }

  async function handleSaveReusable() {
    if (!selectedId || readOnly) return;
    const name = window.prompt('Name for the reusable section');
    if (!name?.trim()) return;
    const result = await saveSection(selectedId, name.trim());
    if (!result.success) {
      setError(result.error);
      return;
    }
    if (websiteId) {
      const savedResult = await listSavedSections(websiteId);
      if (savedResult.success && savedResult.data) setSavedSections(savedResult.data as unknown as SavedRow[]);
    }
    await loadSections(pageId!);
  }

  async function handleDetach() {
    if (!selectedId || readOnly) return;
    if (!confirm('Detach this section from its reusable version? It keeps a copy of the current content.')) return;
    const result = await detachSection(selectedId);
    if (!result.success) {
      setError(result.error);
      return;
    }
    await loadSections(pageId!);
      }

  const isLinked = Boolean(selectedSection?.savedSectionId);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {readOnly && (
        <div className="shrink-0 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          {readOnly} is editing this page. The editor is read-only until their 15-minute lock expires.
        </div>
      )}
      {error && (
        <div className="shrink-0 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
          <button type="button" className="ml-3 underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      <div className="flex h-full overflow-hidden">
        {/* Left: section list */}
        <div className="relative w-56 shrink-0 border-r border-gray-200 bg-white">
          <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
            <DeviceToggle value={device} onChange={setDevice} />
            <span className="text-xs text-gray-400" aria-live="polite">
              {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? 'Save failed' : ''}
            </span>
          </div>
          <SectionPanel
            sections={sections}
            onReorder={handleReorder}
            onDelete={handleDelete}
            onAdd={() => !readOnly && setShowAddMenu((v) => !v)}
            onSelect={setSelectedId}
            selectedId={selectedId}
            onToggleVisibility={handleToggleVisibility}
            onDuplicate={handleDuplicate}
          />
          {showAddMenu && (
            <div className="absolute left-2 right-2 top-24 z-20 max-h-96 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
              <p className="border-b border-gray-100 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-gray-400">
                Add section
              </p>
              <p className="px-3 pb-1 pt-2 text-xs font-medium text-gray-500">New section</p>
              {sectionTypes.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => void handleAddType(t)}
                  className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-blue-50"
                >
                  {t.name}
                </button>
              ))}
              {savedSections.length > 0 && (
                <>
                  <p className="px-3 pb-1 pt-3 text-xs font-medium text-gray-500">Reusable sections</p>
                  {savedSections.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void handleApplySaved(s.id)}
                      className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-blue-50"
                    >
                      {s.name} <span className="text-xs text-gray-400">({s.sectionTypeKey})</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        {/* Center: live preview */}
        <div className="flex flex-1 flex-col bg-gray-100">
          {websiteId && pageId && (
            <div className="mx-auto h-full w-full transition-all" style={{ maxWidth: DEVICE_WIDTHS[device] }}>
              <LivePreviewDraft
                items={previewItems}
                menus={previewMenus}
                pages={pageOptions}
                posts={draftPosts}
                locations={draftLocations}
                forms={draftForms}
                onLanguageChange={setLanguage}
                onNavigatePage={handleNavigatePage}
                sectionIndex={sectionIndex}
                language={language}
                languages={languages}
                websiteName={siteName}
                logoUrl={previewLogoUrl}
                theme={siteTheme}
                mediaById={previewMediaById}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            </div>
          )}
        </div>

        {/* Right: section content editor */}
        <div className="flex w-80 shrink-0 flex-col overflow-hidden border-l border-gray-200 bg-white">
          {selectedSection ? (
            <>
              <div className="flex shrink-0 items-center gap-1 border-b border-gray-200 px-3 py-2">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={past.length === 0 || !!readOnly}
                  className="rounded p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                  aria-label="Undo"
                  title="Undo"
                >
                  <Undo2 size={15} />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={future.length === 0 || !!readOnly}
                  className="rounded p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                  aria-label="Redo"
                  title="Redo"
                >
                  <Redo2 size={15} />
                </button>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="ml-1 h-8 rounded-md border border-gray-300 px-2 text-xs"
                  aria-label="Editor language"
                >
                  {languages.map((l) => (
                    <option key={l} value={l}>
                      {l.toUpperCase()}
                    </option>
                  ))}
                </select>
                <div className="ml-auto flex gap-1">
                  <button
                    type="button"
                    onClick={() => void handleSaveReusable()}
                    disabled={!!readOnly}
                    className="rounded p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                    aria-label="Save as reusable section"
                    title="Save as reusable section"
                  >
                    <Save size={15} />
                  </button>
                  {isLinked && (
                    <button
                      type="button"
                      onClick={() => void handleDetach()}
                      disabled={!!readOnly}
                      className="rounded p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                      aria-label="Detach from reusable section"
                      title="Detach from reusable section"
                    >
                      <Unlink size={15} />
                    </button>
                  )}
                </div>
              </div>
              {selectedType && selectedType.variants.length > 1 && (
                <div className="border-b border-gray-100 px-4 py-2">
                  <label className="flex items-center justify-between text-xs text-gray-500">
                    Variant
                    <select
                      value={selectedSection.variant}
                      disabled={!!readOnly}
                      onChange={(e) => void handleVariantChange(e.target.value)}
                      className="h-8 rounded-md border border-gray-300 px-2 text-xs disabled:opacity-50"
                    >
                      {selectedType.variants.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <div className="flex-1 overflow-y-auto">
                <SectionEditor
                  key={selectedSection.id}
                  schema={selectedType?.contentSchema ?? EMPTY_SCHEMA}
                  value={selectedContent}
                  onChange={handleContentChange}
                  language={language}
                  sectionTypeKey={selectedSection.sectionTypeKey}
                  mediaAssets={mediaAssets}
                  websiteId={websiteId ?? undefined}
                  pages={pageOptions}
                  categories={categoryOptions}
                  forms={formOptions}
                  onMediaUploaded={(asset) =>
                    setMediaAssets((prev) => (prev.some((x) => x.id === asset.id) ? prev : [asset, ...prev]))
                  }
                  disabled={!!readOnly}
                />
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center p-6 text-sm text-gray-400">
              Select a section to edit its content.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
