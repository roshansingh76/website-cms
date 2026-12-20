'use client';

// ── REDESIGN: Sidebar ────────────────────────────────────────────────────────
// Changes vs original:
//  1. USER FOOTER + SIGN OUT (the original sidebar had no user identity and
//     no logout anywhere in the app — signOut was exported but never called).
//     Every layout using this component now always shows who is signed in,
//     their role, and a clear Sign out button. TopBar's user menu also has one.
//  2. PERMISSION-AWARE NAV: website modules the signed-in member has no
//     access to are hidden; VIEW-only modules show a "VIEW" badge instead of
//     looking editable. Super Admins see their platform nav + client sites.
//  3. Active state uses usePathname() — the original relied on an
//     `x-pathname` header that no middleware ever set (always "/").
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { clsx } from 'clsx';
import {
  LayoutDashboard, Settings, FileText, BookOpen, Image, Menu, Palette,
  FileInput, Search, Globe, Upload, MapPin, PenSquare, LogOut, Users, Shield, Home, PanelLeft,
} from 'lucide-react';
import type { ModuleKey } from '@/types';

export interface SidebarUser { name: string; email: string; role: string }

export interface SidebarProps {
  user: SidebarUser;
  tenantName?: string | null;
  planName?: string | null;
  websiteId?: number;
  websiteName?: string | null;
  /** Effective per-module permissions for this website; null = full (owner) or platform (super admin = view-only). */
  permissions?: Partial<Record<ModuleKey, 'NONE' | 'VIEW' | 'EDIT'>> | null;
  canPublish?: boolean;
  /** Super Admin support view: every module shows a VIEW badge. */
  readOnly?: boolean;
  /** Quick-switch website list (id + name) shown under Account / Platform. */
  websites?: { id: number; name: string }[];
  /** Back-compat: pathname from the server layout. Prefer usePathname(). */
  activePath?: string;
}

interface NavItem { label: string; href: string; icon: React.ReactNode; module?: ModuleKey | 'publishing' | 'languages' }

function roleShort(role: string): string {
  return role === 'SUPER_ADMIN' ? 'Super Admin' : role === 'CLIENT' ? 'Owner' : 'Member';
}
function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
}

export function Sidebar({
  user, tenantName, planName, websiteId, websiteName, permissions, canPublish, readOnly, websites,
}: SidebarProps) {
  const pathname = usePathname() ?? '/';
  // v7.2: collapsible sidebar (persisted in localStorage; desktop + mobile
  // drawer instances sync via a window event carrying the explicit value).
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem('cms-sidebar-collapsed') === '1') setCollapsed(true);
    } catch { /* storage unavailable: stay expanded */ }
    const onToggle = (e: Event) => {
      const v = (e as CustomEvent<{ value: boolean }>).detail?.value;
      if (typeof v === 'boolean') setCollapsed(v);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'cms-sidebar-collapsed') setCollapsed(e.newValue === '1');
    };
    window.addEventListener('cms:sidebar-collapsed', onToggle);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('cms:sidebar-collapsed', onToggle);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem('cms-sidebar-collapsed', next ? '1' : '0'); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('cms:sidebar-collapsed', { detail: { value: next } }));
  };
  const isSuper = user.role === 'SUPER_ADMIN';
  const base = websiteId ? `/${websiteId}` : '';
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));

  const websiteLinks: NavItem[] = [
    { label: 'Overview', href: `${base}/overview`, icon: <LayoutDashboard size={16} /> },
    { label: 'Editor', href: `${base}/editor`, icon: <PenSquare size={16} />, module: 'pages' },
    { label: 'Pages', href: `${base}/pages`, icon: <FileText size={16} />, module: 'pages' },
    { label: 'Blog', href: `${base}/blog`, icon: <BookOpen size={16} />, module: 'blog' },
    { label: 'Media', href: `${base}/media`, icon: <Image size={16} />, module: 'media' },
    { label: 'Navigation', href: `${base}/navigation`, icon: <Menu size={16} />, module: 'navigation' },
    { label: 'Theme', href: `${base}/theme`, icon: <Palette size={16} />, module: 'theme' },
    { label: 'Forms', href: `${base}/forms`, icon: <FileInput size={16} />, module: 'forms' },
    { label: 'SEO', href: `${base}/seo`, icon: <Search size={16} />, module: 'seo' },
    { label: 'Languages', href: `${base}/languages`, icon: <Globe size={16} />, module: 'languages' },
    { label: 'Publishing', href: `${base}/publishing`, icon: <Upload size={16} />, module: 'publishing' },
    { label: 'Contact', href: `${base}/contact`, icon: <MapPin size={16} />, module: 'contact' },
    { label: 'Settings', href: `${base}/settings`, icon: <Settings size={16} /> },
  ];

  const visibleWebsiteLinks = websiteLinks.filter((item) => {
    if (item.module === 'languages') return !permissions; // owner-only page (languages.ts uses requireWebsiteOwner)
    if (!permissions || !item.module) return true;
    if (item.module === 'publishing') return true; // always visible, shows LOCKED when not allowed
    return permissions[item.module] !== 'NONE';
  });

  function navLink(item: NavItem) {
    const active = isActive(item.href);
    const isViewOnly =
      !!readOnly ||
      (!!permissions && !!item.module && item.module !== 'publishing' && item.module !== 'languages' && permissions[item.module] === 'VIEW');
    const isPublishLocked = item.module === 'publishing' && canPublish === false;
    return (
      <Link
        key={item.href}
        href={item.href}
        title={collapsed ? item.label : undefined}
        className={clsx(
          'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
          collapsed && 'justify-center px-2',
          active
            ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/25'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
        )}
      >
        <span className={active ? 'text-white' : 'text-slate-400 group-hover:text-slate-500'}>{item.icon}</span>
        {!collapsed && <span>{item.label}</span>}
        {!collapsed && isViewOnly && (
          <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">VIEW</span>
        )}
        {!collapsed && isPublishLocked && (
          <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">LOCKED</span>
        )}
      </Link>
    );
  }

  return (
    <aside className={`flex h-full shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 ${collapsed ? 'w-[68px]' : 'w-64'}`}>
      {/* Brand / account context */}
      <div className="border-b border-slate-100 px-4 py-4">
        <div className={`flex ${collapsed ? 'flex-col items-center gap-2' : 'items-center gap-3'}`}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-indigo-600 text-sm font-extrabold text-white">
            {initials(tenantName ?? 'Platform')}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-slate-900">
                {tenantName ?? 'Platform Admin'}
              </span>
              <span className="block text-xs text-slate-500">
                {isSuper ? 'Super Admin console' : planName ? `${planName} plan` : 'Project CMS'}
              </span>
            </span>
          )}
          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <PanelLeft size={17} />
          </button>
        </div>
      </div>

<div className={`flex-1 overflow-y-auto py-3 ${collapsed ? 'px-2' : 'px-3'}`}>
        {isSuper ? (
          <>
            {!collapsed && (<p className="px-3 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Platform</p>)}
            <nav className="flex flex-col gap-0.5">
              {navLink({ label: 'Overview', href: '/admin', icon: <LayoutDashboard size={16} /> })}
              {navLink({ label: 'Clients', href: '/admin/clients', icon: <Users size={16} /> })}
              {navLink({ label: 'Audit log', href: '/admin/audit-log', icon: <Shield size={16} /> })}
            </nav>
            {!collapsed && (
              <p className="px-3 pb-1.5 pt-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Client websites · read-only
              </p>
            )}
            <nav className="flex flex-col gap-0.5">
              {(websites ?? []).map((w) =>
                navLink({
                  label: w.name,
                  href: `/${w.id}/overview`,
                  icon: collapsed ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-[10px] font-bold text-indigo-700">
                      {initials(w.name)}
                    </span>
                  ) : (
                    <Globe size={16} />
                  ),
                }),
              )}
            </nav>
            {websiteId && (
              <>
                {!collapsed && (
                  <p className="truncate px-3 pb-1.5 pt-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {websiteName ?? 'Website'} · read-only
                  </p>
                )}
                <nav className="flex flex-col gap-0.5">{visibleWebsiteLinks.map(navLink)}</nav>
              </>
            )}
          </>
        ) : (
          <>
            {!collapsed && (<p className="px-3 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Account</p>)}
            <nav className="flex flex-col gap-0.5">
              {navLink({ label: 'Dashboard', href: '/', icon: <Home size={16} /> })}
              {navLink({ label: 'Settings', href: '/settings', icon: <Settings size={16} /> })}
              {/* REDESIGN v3: Team & access was buried as a Settings tab with no
                  entry point — account owners could not find user management.
                  Owner-only: inviteSubUser/listTeamMembers require CLIENT server-side. */}
              {user.role === 'CLIENT' &&
                navLink({ label: 'Team & access', href: '/settings?tab=team', icon: <Users size={16} /> })}
            </nav>

            {websiteId && (
              <>
                {!collapsed && (
                  <p className="truncate px-3 pb-1.5 pt-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {websiteName ?? 'Website'}
                  </p>
                )}
                <nav className="flex flex-col gap-0.5">{visibleWebsiteLinks.map(navLink)}</nav>
              </>
            )}

            {!collapsed && (
              <p className="px-3 pb-1.5 pt-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">Websites</p>
            )}
            <nav className="flex flex-col gap-0.5">
              {(websites ?? []).map((w) =>
                navLink({
                  label: w.name,
                  href: `/${w.id}/overview`,
                  icon: collapsed ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-[10px] font-bold text-indigo-700">
                      {initials(w.name)}
                    </span>
                  ) : (
                    <Globe size={16} />
                  ),
                }),
              )}
              {(!websites || websites.length === 0) && (
                <p className="px-3 py-1 text-xs text-slate-400">No websites yet.</p>
              )}
            </nav>
          </>
        )}
      </div>

      {/* User footer — identity + the (previously missing) Sign out */}
      <div className="border-t border-slate-100 p-3">
        <div className={`flex items-center gap-2.5 px-1 pb-2.5 ${collapsed ? 'justify-center px-0' : ''}`}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-indigo-700 text-xs font-bold text-white">
            {initials(user.name)}
          </span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-slate-900">{user.name}</span>
                <span className="block truncate text-xs text-slate-500">{user.email}</span>
              </span>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                {roleShort(user.role)}
              </span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('cms:open-palette'))}
          title="Quick search (⌘K)"
          className="mb-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
        >
          <Search size={16} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">Quick search</span>
              <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">⌘K</kbd>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => void signOut({ callbackUrl: '/login' })}
          title="Sign out"
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white text-sm font-semibold text-rose-600 transition-colors hover:bg-rose-50"
        >
          <LogOut size={16} className="shrink-0" />
          {!collapsed && 'Sign out'}
        </button>
      </div>
    </aside>
  );
}
