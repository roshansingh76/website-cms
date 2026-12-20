'use client';

// ── NEW: TopBar ──────────────────────────────────────────────────────────────
//  - Breadcrumb/page title + global search (⌘K focuses it; submit navigates
//    to the dashboard list with ?q= so list pages can filter server-side).
//  - Mobile navigation drawer (the original layouts had no mobile nav at all).
//  - User menu with identity, role, Settings and a clear Sign out item
//    (second logout entry point, in addition to the sidebar footer).
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { Bell, ChevronDown, Home, LogOut, Menu, Search, Settings, X } from 'lucide-react';
import type { SidebarUser } from '@/components/ui/Sidebar';
import { CommandPalette, OPEN_PALETTE_EVENT } from '@/components/ui/CommandPalette';
import type { ModuleKey } from '@/types';

export interface TopBarProps {
  user: SidebarUser;
  title: string;
  subtitle?: string | null;
  /** The <Sidebar/> element (rendered inside the mobile drawer). */
  sidebarNav?: React.ReactNode;
  /** v7.2: optional data for the ⌘K command palette (additive). */
  websites?: { id: number; name: string }[];
  websiteId?: number | null;
  permissions?: Partial<Record<ModuleKey, 'NONE' | 'VIEW' | 'EDIT'>> | null;
  canPublish?: boolean;
  readOnly?: boolean;
}

function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
}
function roleLabel(role: string): string {
  return role === 'SUPER_ADMIN' ? 'Super Admin' : role === 'CLIENT' ? 'Account owner' : 'Team member';
}

export function TopBar({ user, title, subtitle, sidebarNav, websites, websiteId, permissions, canPublish, readOnly }: TopBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMenuOpen(false); setDrawerOpen(false); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        // v7.2: ⌘K now opens the command palette (the search box below
        // still works exactly as before when typed into directly).
        e.preventDefault();
        window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const isSuper = user.role === 'SUPER_ADMIN';

  return (
    <>
      <header className="flex h-[60px] shrink-0 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 lg:hidden"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation"
        >
          <Menu size={18} />
        </button>

        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold tracking-tight text-slate-900">{title}</p>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>

        <form
          className="relative ml-auto hidden w-72 max-w-[34vw] md:block"
          onSubmit={(e) => {
            e.preventDefault();
            router.push(query.trim() ? `/?q=${encodeURIComponent(query.trim())}` : '/');
          }}
        >
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search websites…"
            className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-12 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/15"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
            ⌘K
          </kbd>
        </form>

        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 md:hidden"
          aria-label="Quick search"
        >
          <Search size={18} />
        </button>

        <button
          type="button"
          onClick={() => router.refresh()}
          className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          aria-label="Notifications"
        >
          <Bell size={18} />
          <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 text-xs font-bold text-white">
              {initials(user.name)}
            </span>
            <span className="hidden sm:inline">{user.name.split(' ')[0]}</span>
            <ChevronDown size={15} className="text-slate-400" />
          </button>

          {menuOpen && (
            <>
              <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10" role="menu">
                <div className="border-b border-slate-100 px-3 py-2.5">
                  <p className="text-sm font-bold text-slate-900">{user.name}</p>
                  <p className="truncate text-xs text-slate-500">{user.email}</p>
                  <span className="mt-2 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                    {roleLabel(user.role)}
                  </span>
                </div>
                <Link href={isSuper ? '/admin' : '/'} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100" role="menuitem">
                  <Home size={16} className="text-slate-400" /> Dashboard
                </Link>
                {!isSuper && (
                  <Link href="/settings" className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100" role="menuitem">
                    <Settings size={16} className="text-slate-400" /> Account settings
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void signOut({ callbackUrl: '/login' })}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-rose-600 hover:bg-rose-50"
                  role="menuitem"
                >
                  <LogOut size={16} /> Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Close navigation" className="absolute inset-0 bg-slate-900/50" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 shadow-2xl">
            {sidebarNav}
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500"
              aria-label="Close navigation"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      <CommandPalette
        websites={websites}
        websiteId={websiteId}
        role={user.role}
        permissions={permissions}
        canPublish={canPublish}
        readOnly={readOnly}
      />
    </>
  );
}
