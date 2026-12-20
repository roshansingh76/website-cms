'use client';

// ── v7.2: Command palette (⌘K) ───────────────────────────────────────────────
// Additive panel upgrade — no existing behaviour is removed:
//  • ⌘K / Ctrl+K (or the sidebar "Quick search" button / TopBar button)
//    opens a searchable palette: jump to any module of the current site,
//    switch between owned websites, or open account/platform pages.
//  • The TopBar search box still works exactly as before (filters the
//    dashboard website list via ?q=); ⌘K now opens this richer palette
//    instead of merely focusing that input.
//  • Module visibility mirrors the Sidebar's permission rules.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpen, CornerDownLeft, FileInput, FileText, Globe, Home, Image as ImageIcon,
  LayoutDashboard, MapPin, Menu, Palette as PaletteIcon, PenSquare, Plus, Search,
  Settings, Shield, Upload, Users, type LucideIcon,
} from 'lucide-react';
import type { ModuleKey } from '@/types';

export const OPEN_PALETTE_EVENT = 'cms:open-palette';

export interface CommandPaletteProps {
  websites?: { id: number; name: string }[];
  websiteId?: number | null;
  role?: string;
  /** Same semantics as Sidebar: null = full access (owner) / platform view. */
  permissions?: Partial<Record<ModuleKey, 'NONE' | 'VIEW' | 'EDIT'>> | null;
  canPublish?: boolean;
  readOnly?: boolean;
}

interface PaletteItem {
  label: string;
  hint?: string;
  href: string;
  icon: LucideIcon;
  keywords?: string;
}
interface PaletteGroup {
  heading: string;
  items: PaletteItem[];
}

interface ModuleDef {
  label: string;
  suffix: string;
  icon: LucideIcon;
  module?: ModuleKey | 'publishing' | 'languages';
  keywords: string;
}

const MODULES: ModuleDef[] = [
  { label: 'Overview', suffix: 'overview', icon: LayoutDashboard, keywords: 'home dashboard stats' },
  { label: 'Editor', suffix: 'editor', icon: PenSquare, module: 'pages', keywords: 'edit sections builder design' },
  { label: 'Pages', suffix: 'pages', icon: FileText, module: 'pages', keywords: 'page list create order' },
  { label: 'Blog', suffix: 'blog', icon: BookOpen, module: 'blog', keywords: 'posts articles categories tags' },
  { label: 'Media', suffix: 'media', icon: ImageIcon, module: 'media', keywords: 'images files uploads library' },
  { label: 'Navigation', suffix: 'navigation', icon: Menu, module: 'navigation', keywords: 'menu header footer links' },
  { label: 'Theme', suffix: 'theme', icon: PaletteIcon, module: 'theme', keywords: 'colours colors fonts layout style' },
  { label: 'Forms', suffix: 'forms', icon: FileInput, module: 'forms', keywords: 'form submissions inbox' },
  { label: 'SEO', suffix: 'seo', icon: Search, module: 'seo', keywords: 'meta title description redirects' },
  { label: 'Languages', suffix: 'languages', icon: Globe, module: 'languages', keywords: 'translations locales i18n rtl' },
  { label: 'Publishing', suffix: 'publishing', icon: Upload, module: 'publishing', keywords: 'publish deploy go live versions rollback' },
  { label: 'Contact', suffix: 'contact', icon: MapPin, module: 'contact', keywords: 'locations offices address' },
  { label: 'Website settings', suffix: 'settings', icon: Settings, keywords: 'siteurl webhook logo api keys danger zone' },
];

export function CommandPalette({ websites, websiteId, role, permissions }: CommandPaletteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // ⌘K / Ctrl+K anywhere, plus the explicit event (sidebar + TopBar buttons).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, []);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const groups = useMemo<PaletteGroup[]>(() => {
    const out: PaletteGroup[] = [];
    const isSuper = role === 'SUPER_ADMIN';

    if (websiteId) {
      const visible = MODULES.filter((m) => {
        if (m.module === 'languages') return !permissions; // owner-only, mirrors Sidebar
        if (m.module === 'publishing') return true;
        if (!permissions || !m.module) return true;
        return permissions[m.module] !== 'NONE';
      });
      out.push({
        heading: 'This website',
        items: visible.map((m) => ({
          label: m.label,
          href: `/${websiteId}/${m.suffix}`,
          icon: m.icon,
          keywords: m.keywords,
        })),
      });
    }

    if (websites && websites.length > 0) {
      out.push({
        heading: isSuper ? 'Client websites' : 'Switch website',
        items: websites.map((w) => ({
          label: w.name,
          hint: 'Open overview',
          href: `/${w.id}/overview`,
          icon: Globe,
          keywords: 'site switch open',
        })),
      });
    }

    const account: PaletteItem[] = [
      { label: 'Dashboard', href: '/', icon: Home, keywords: 'home websites list' },
    ];
    if (!isSuper) {
      account.push(
        { label: 'Create new website', href: '/new-website', icon: Plus, keywords: 'add new site create' },
        { label: 'Account settings', href: '/settings', icon: Settings, keywords: 'profile password account' },
      );
      if (role === 'CLIENT') {
        account.push({ label: 'Team & access', href: '/settings?tab=team', icon: Users, keywords: 'sub users invite permissions members' });
      }
    }
    out.push({ heading: 'Account', items: account });

    if (isSuper) {
      out.push({
        heading: 'Platform',
        items: [
          { label: 'Admin overview', href: '/admin', icon: LayoutDashboard, keywords: 'platform home' },
          { label: 'Clients', href: '/admin/clients', icon: Users, keywords: 'tenants customers accounts' },
          { label: 'Plans', href: '/admin/plans', icon: Shield, keywords: 'pricing plans limits' },
          { label: 'Templates', href: '/admin/templates', icon: PaletteIcon, keywords: 'starter templates' },
          { label: 'Audit log', href: '/admin/audit-log', icon: Shield, keywords: 'activity history security log' },
        ],
      });
    }
    return out;
  }, [websiteId, websites, permissions, role]);

  const filtered = useMemo<PaletteGroup[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        heading: g.heading,
        items: g.items.filter((i) =>
          `${i.label} ${i.hint ?? ''} ${i.keywords ?? ''}`.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  const flat = useMemo(() => filtered.flatMap((g) => g.items), [filtered]);
  useEffect(() => { setActive(0); }, [query]);

  if (!open) return null;

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (flat.length ? (a + 1) % flat.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (flat.length ? (a - 1 + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = flat[active];
      if (item) go(item.href);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  let runningIndex = -1;

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label="Quick search">
      <button
        type="button"
        aria-label="Close quick search"
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]"
        onClick={() => setOpen(false)}
      />
      <div className="absolute inset-x-4 top-[10%] mx-auto w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/30">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4">
          <Search size={18} className="shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKey}
            placeholder="Search modules, websites, settings…"
            className="h-14 w-full bg-transparent text-[15px] text-slate-900 outline-none placeholder:text-slate-400"
          />
          <kbd className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">ESC</kbd>
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-2" role="listbox">
          {flat.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-slate-400">
              No results for “{query}”. Try “blog”, “media” or a website name.
            </p>
          ) : (
            filtered.map((g) => (
              <div key={g.heading}>
                <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">{g.heading}</p>
                {g.items.map((item) => {
                  runningIndex += 1;
                  const idx = runningIndex;
                  const Icon = item.icon;
                  const isActive = idx === active;
                  return (
                    <button
                      key={`${g.heading}-${item.href}-${item.label}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => go(item.href)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${
                        isActive ? 'bg-indigo-50 text-indigo-900' : 'text-slate-700'
                      }`}
                    >
                      <Icon size={17} className={isActive ? 'text-indigo-600' : 'text-slate-400'} />
                      <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                      {item.hint && <span className="shrink-0 text-xs text-slate-400">{item.hint}</span>}
                      {isActive && <CornerDownLeft size={14} className="shrink-0 text-indigo-400" />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-400">
          <span><kbd className="font-semibold text-slate-500">↑↓</kbd> navigate</span>
          <span><kbd className="font-semibold text-slate-500">↵</kbd> open</span>
          <span><kbd className="font-semibold text-slate-500">esc</kbd> close</span>
          <span className="ml-auto hidden sm:inline">⌘K quick search</span>
        </div>
      </div>
    </div>
  );
}
