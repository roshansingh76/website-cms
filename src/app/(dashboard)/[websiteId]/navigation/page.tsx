'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { tr } from '@/lib/i18n';
import { getMenu, upsertMenuItem, deleteMenuItem, reorderMenuItems } from '@/actions/navigation';
import { listPages } from '@/actions/pages';
import { listPosts, listCategories } from '@/actions/blog';
import { listSectionIndex } from '@/actions/sections';
import { MenuLocation } from '@/types';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ChevronDown, ChevronUp, Plus, Trash2, GripVertical } from 'lucide-react';
// REDESIGN v4.1: drag-to-reorder (plus preserved parentItemId, checked
// reorder result, unsaved-changes indicators).
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

// REDESIGN v3.3: the original page forced every item to linkType URL with a
// raw text box ("URL or /path") — but the server requires a real absolute
// URL for URL items, so /path entries failed validation silently; deletes
// only removed the row locally (items reappeared on reload); and the drag
// handle did nothing. This version uses your backend properly:
//  - Page / Blog post / Category targets are pickers (linkType + targetId)
//  - Web address items validate as absolute https:// URLs
//  - Delete calls deleteMenuItem, reorder uses ↑/↓ + reorderMenuItems
//  - Other languages in the label object are preserved when saving

interface NavigationPageProps {
  params: Promise<{ websiteId: string }>;
}

type LinkKind = 'PAGE' | 'POST' | 'CATEGORY' | 'SECTION' | 'URL';

interface DraftItem {
  id?: number;
  label: string;
  labelObj?: Record<string, string>;
  linkType: LinkKind;
  targetId: number | null;
  url: string;
  openInNewTab: boolean;
  parentItemId?: number | null;
}

interface TargetOption {
  id: number;
  label: string;
}

type WhichMenu = 'header' | 'footer';

const selectClass = 'h-10 rounded-md border border-gray-300 bg-white px-3 text-sm disabled:opacity-50';

function toDraft(item: {
  id: number;
  label: unknown;
  linkType: string;
  targetId: number | null;
  url: string | null;
  openInNewTab: boolean;
  parentItemId?: number | null;
}): DraftItem {
  const labelObj =
    item.label && typeof item.label === 'object' && !Array.isArray(item.label)
      ? (item.label as Record<string, string>)
      : undefined;
  const linkType: LinkKind =
    item.linkType === 'POST' || item.linkType === 'CATEGORY' || item.linkType === 'SECTION' || item.linkType === 'URL'
      ? item.linkType
      : 'PAGE';
  return {
    id: item.id,
    label: labelObj?.en ?? (typeof item.label === 'string' ? item.label : ''),
    labelObj,
    linkType,
    targetId: item.targetId ?? null,
    url: item.url ?? '',
    openInNewTab: Boolean(item.openInNewTab),
    parentItemId: item.parentItemId ?? null,
  };
}

function SortableMenuRow({ id, children }: { id: string | number; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : undefined, position: isDragging ? 'relative' : undefined, zIndex: isDragging ? 10 : undefined }}
      className="flex items-center gap-1"
    >
      <span {...attributes} {...listeners} className="-ml-1 cursor-grab touch-none p-1 text-gray-400 active:cursor-grabbing" title="Drag to reorder" aria-label="Drag to reorder">
        <GripVertical size={16} />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export default function NavigationPage({ params }: NavigationPageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [headerItems, setHeaderItems] = useState<DraftItem[]>([]);
  const [footerItems, setFooterItems] = useState<DraftItem[]>([]);
  const [headerMenuId, setHeaderMenuId] = useState<number | null>(null);
  const [footerMenuId, setFooterMenuId] = useState<number | null>(null);
  const [removedIds, setRemovedIds] = useState<Record<WhichMenu, number[]>>({ header: [], footer: [] });
  const [pages, setPages] = useState<TargetOption[]>([]);
  const [posts, setPosts] = useState<TargetOption[]>([]);
  const [categories, setCategories] = useState<TargetOption[]>([]);
  const [sections, setSections] = useState<TargetOption[]>([]);
  const [savingMenu, setSavingMenu] = useState<WhichMenu | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedMenu, setSavedMenu] = useState<WhichMenu | null>(null);
  const [dirtyMenus, setDirtyMenus] = useState<Record<WhichMenu, boolean>>({ header: false, footer: false });
  const navSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const loadAll = useCallback(async (id: number) => {
    const [headerResult, footerResult, pagesResult, postsResult, categoriesResult, sectionsResult] = await Promise.all([
      getMenu(id, MenuLocation.HEADER),
      getMenu(id, MenuLocation.FOOTER),
      listPages(id).catch(() => null),
      listPosts(id).catch(() => null),
      listCategories(id).catch(() => null),
      listSectionIndex(id).catch(() => null),
    ]);
    if (headerResult.success && headerResult.data) {
      setHeaderMenuId(headerResult.data.id);
      setHeaderItems(headerResult.data.items.map(toDraft));
    }
    if (footerResult.success && footerResult.data) {
      setFooterMenuId(footerResult.data.id);
      setFooterItems(footerResult.data.items.map(toDraft));
    }
    if (pagesResult?.success && pagesResult.data) {
      setPages(
        pagesResult.data.map((p) => ({
          id: p.id,
          label:
            tr(p.title, 'en', 'en') ||
            tr(p.slug, 'en', 'en') ||
            `Page #${p.id}`,
        })),
      );
    }
    if (postsResult?.success && postsResult.data) {
      setPosts(
        postsResult.data.map((p) => ({
          id: p.id,
          label: tr((p as { title: unknown }).title, 'en', 'en') || `Post #${p.id}`,
        })),
      );
    }
    if (categoriesResult?.success && categoriesResult.data) {
      setCategories(
        categoriesResult.data.map((c) => ({
          id: c.id,
          label: tr(c.name, 'en', 'en') || `Category #${c.id}`,
        })),
      );
    }
    if (sectionsResult?.success && sectionsResult.data) {
      const pageLabels = new Map<number, string>();
      if (pagesResult?.success && pagesResult.data) {
        for (const p of pagesResult.data as Array<{ id: number; title: unknown; slug: unknown }>) {
          pageLabels.set(p.id, tr(p.title, 'en', 'en') || tr(p.slug, 'en', 'en') || `Page #${p.id}`);
        }
      }
      setSections(sectionsResult.data.map((sec) => ({
        id: sec.id,
        label: `${pageLabels.get(sec.pageId) ?? `Page #${sec.pageId}`} — ${sec.sectionTypeKey} section #${sec.id}`,
      })));
    }
    setDirtyMenus({ header: false, footer: false });
  }, []);

  useEffect(() => {
    params.then(async ({ websiteId: wId }) => {
      const id = parsePositiveSafeInteger(wId);
      setWebsiteId(id);
      if (!id) return;
      await loadAll(id);
    });
  }, [params, loadAll]);

  function itemsOf(which: WhichMenu): DraftItem[] {
    return which === 'header' ? headerItems : footerItems;
  }
  function setItemsOf(which: WhichMenu, next: DraftItem[]) {
    setDirtyMenus((prev) => (prev[which] ? prev : { ...prev, [which]: true }));
    if (which === 'header') setHeaderItems(next);
    else setFooterItems(next);
  }
  function updateItem(which: WhichMenu, index: number, patch: Partial<DraftItem>) {
    setItemsOf(which, itemsOf(which).map((it, i) => (i === index ? { ...it, ...patch } : it)));
    setSavedMenu(null);
  }
  function moveItem(which: WhichMenu, index: number, dir: -1 | 1) {
    const items = [...itemsOf(which)];
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target], items[index]];
    setItemsOf(which, items);
    setSavedMenu(null);
  }
  function deleteItem(which: WhichMenu, index: number) {
    const item = itemsOf(which)[index];
    if (item?.id) {
      setRemovedIds((prev) => ({ ...prev, [which]: [...prev[which], item.id!] }));
    }
    setItemsOf(which, itemsOf(which).filter((_, i) => i !== index));
    setSavedMenu(null);
  }
  function addItem(which: WhichMenu) {
    setItemsOf(which, [
      ...itemsOf(which),
      {
        label: 'New link',
        linkType: 'PAGE',
        targetId: pages[0]?.id ?? null,
        url: '',
        openInNewTab: false,
      },
    ]);
    setSavedMenu(null);
  }

  async function handleSave(which: WhichMenu) {
    const menuId = which === 'header' ? headerMenuId : footerMenuId;
    const items = itemsOf(which);
    setError(null);
    setSavedMenu(null);
    if (!menuId) {
      setError('This menu has not been created yet — reload the page and try again.');
      return;
    }
    for (const item of items) {
      if (!item.label.trim()) {
        setError('Every menu item needs a label.');
        return;
      }
      if (item.linkType === 'URL') {
        if (!/^(https?:\/\/|mailto:|tel:|#|\/)/i.test(item.url.trim()) && !/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(item.url.trim())) {
          setError(`“${item.label}”: enter a web address (example.com works too — we add https://) — or choose “Page” if it’s a page on this site.`);
          return;
        }
      } else if (!item.targetId) {
        setError(`“${item.label}”: choose which ${item.linkType === 'PAGE' ? 'page' : item.linkType === 'POST' ? 'blog post' : item.linkType === 'SECTION' ? 'section' : 'category'} it links to.`);
        return;
      }
    }

    setSavingMenu(which);
    try {
      for (const removedId of removedIds[which]) {
        const result = await deleteMenuItem(removedId);
        if (!result.success) {
          setError(result.error);
          return;
        }
      }
      const savedIds: number[] = [];
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const result = await upsertMenuItem(menuId, {
          id: item.id,
          label: { ...(item.labelObj ?? {}), en: item.label.trim() },
          linkType: item.linkType,
          targetId: item.linkType === 'URL' ? null : item.targetId,
          url: item.linkType === 'URL' ? item.url.trim() : null,
          openInNewTab: item.linkType === 'URL' ? item.openInNewTab : false,
          parentItemId: item.parentItemId ?? null,
          order: idx,
        });
        if (!result.success) {
          setError(result.error);
          return;
        }
        savedIds.push(result.data.id);
      }
      if (savedIds.length > 0) {
        const reorderResult = await reorderMenuItems(menuId, savedIds);
        if (!reorderResult.success) {
          setError(reorderResult.error);
          return;
        }
      }
      setDirtyMenus((prev) => ({ ...prev, [which]: false }));
      setRemovedIds((prev) => ({ ...prev, [which]: [] }));
      setSavedMenu(which);
      if (websiteId) await loadAll(websiteId);
    } catch {
      setError('Could not save the menu. Please try again.');
    } finally {
      setSavingMenu(null);
    }
  }

  function handleMenuDragEnd(which: WhichMenu) {
    return (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const items = itemsOf(which);
      const ids = items.map((it, idx) => it.id ?? "new-" + which + "-" + idx);
      const oldIndex = ids.indexOf(active.id);
      const newIndex = ids.indexOf(over.id);
      if (oldIndex < 0 || newIndex < 0) return;
      setItemsOf(which, arrayMove(items, oldIndex, newIndex));
    };
  }

  function optionsFor(item: DraftItem): TargetOption[] {
    return item.linkType === 'PAGE' ? pages : item.linkType === 'POST' ? posts : item.linkType === 'SECTION' ? sections : categories;
  }
  function targetNoun(kind: LinkKind): string {
    return kind === 'PAGE' ? 'page' : kind === 'POST' ? 'blog post' : kind === 'SECTION' ? 'section' : 'category';
  }

  function renderMenu(which: WhichMenu, title: string) {
    const items = itemsOf(which);
    return (
      <section className="rounded-lg border border-gray-200 bg-white p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <div className="flex items-center gap-2">
            {savedMenu === which && <span className="text-sm text-green-600">Saved</span>}
            {dirtyMenus[which] && <span className="text-xs font-medium text-amber-600">Unsaved changes — click Save menu</span>}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => addItem(which)}
              disabled={savingMenu !== null}
            >
              <Plus size={14} /> Add item
            </Button>
            <Button size="sm" loading={savingMenu === which} onClick={() => void handleSave(which)}>
              Save menu
            </Button>
          </div>
        </div>

        <DndContext sensors={navSensors} collisionDetection={closestCenter} onDragEnd={handleMenuDragEnd(which)}>
          <SortableContext items={items.map((it, idx) => it.id ?? "new-" + which + "-" + idx)} strategy={verticalListSortingStrategy}>
            <div className="space-y-2">
          {items.map((item, i) => {
            const options = optionsFor(item);
            const targetMissing =
              item.linkType !== 'URL' && item.targetId != null && !options.some((o) => o.id === item.targetId);
            return (
              <SortableMenuRow key={item.id ?? "new-" + i} id={item.id ?? "new-" + which + "-" + i}>
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-gray-100 bg-gray-50 p-2">
                <div className="flex flex-col">
                  <button
                    type="button"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30"
                    disabled={i === 0}
                    onClick={() => moveItem(which, i, -1)}
                    aria-label={`Move “${item.label}” up`}
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    type="button"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30"
                    disabled={i === items.length - 1}
                    onClick={() => moveItem(which, i, 1)}
                    aria-label={`Move “${item.label}” down`}
                  >
                    <ChevronDown size={15} />
                  </button>
                </div>
                <div className="min-w-44 flex-1">
                  <Input
                    value={item.label}
                    onChange={(e) => updateItem(which, i, { label: e.target.value })}
                    placeholder="Label"
                  />
                </div>
                <select
                  value={item.linkType}
                  onChange={(e) => {
                    const linkType = e.target.value as LinkKind;
                    const first =
                      linkType === 'PAGE' ? pages[0] : linkType === 'POST' ? posts[0] : linkType === 'CATEGORY' ? categories[0] : linkType === 'SECTION' ? sections[0] : undefined;
                    updateItem(which, i, {
                      linkType,
                      targetId: linkType === 'URL' ? null : (first?.id ?? null),
                      url: linkType === 'URL' && !item.url ? 'https://' : item.url,
                    });
                  }}
                  className={selectClass}
                  aria-label="Link type"
                >
                  <option value="PAGE">Page</option>
                  <option value="POST">Blog post</option>
                  <option value="CATEGORY">Blog category</option>
                  <option value="SECTION">Section on a page</option>
                  <option value="URL">Web address</option>
                </select>
                {item.linkType === 'URL' ? (
                  <>
                    <div className="min-w-52 flex-1">
                      <Input
                        type="url"
                        value={item.url}
                        onChange={(e) => updateItem(which, i, { url: e.target.value })}
                        placeholder="https://example.com/page"
                      />
                    </div>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-600">
                      <input
                        type="checkbox"
                        checked={item.openInNewTab}
                        onChange={(e) => updateItem(which, i, { openInNewTab: e.target.checked })}
                        className="h-4 w-4 rounded text-indigo-600"
                      />
                      New tab
                    </label>
                  </>
                ) : (
                  <select
                    value={item.targetId ?? ''}
                    onChange={(e) =>
                      updateItem(which, i, { targetId: e.target.value ? Number(e.target.value) : null })
                    }
                    className={`${selectClass} min-w-48 flex-1`}
                    aria-label={`Choose ${targetNoun(item.linkType)}`}
                  >
                    <option value="" disabled>
                      Choose a {targetNoun(item.linkType)}…
                    </option>
                    {targetMissing && (
                      <option value={item.targetId ?? undefined}>
                        (missing {targetNoun(item.linkType)} #{item.targetId})
                      </option>
                    )}
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => deleteItem(which, i)}
                  className="rounded p-1 text-gray-400 hover:text-red-500"
                  aria-label={`Remove “${item.label}”`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              </SortableMenuRow>
            );
          })}
            </div>
          </SortableContext>
        </DndContext>
          {items.length === 0 && (
            <p className="py-4 text-center text-sm text-gray-400">
              No items yet — click “Add item” and link it to a page, post, or web address.
            </p>
          )}
      </section>
    );
  }

  return (
    <div className="space-y-8 p-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Navigation</h1>
        <p className="mt-1 max-w-xl text-sm text-gray-500">
          Link items to your pages, blog posts or categories with the picker — or to an external
          web address. Drag the grip handle (or use ↑ ↓) to reorder, then Save menu. Changes appear on the published site after
          the next publish.
        </p>
      </div>
      {error && (
        <p className="max-w-2xl rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}
      {renderMenu('header', 'Header menu')}
      {renderMenu('footer', 'Footer menu')}
    </div>
  );
}
