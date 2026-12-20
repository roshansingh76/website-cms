import React from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  PenSquare, FileText, BookOpen, Image as ImageIcon, Menu, Palette,
  FileInput, Search, Globe, Upload, MapPin, Settings, Lock, Eye,
} from 'lucide-react';
import { db } from '@/lib/prisma';
import { getWebsiteContext } from '@/lib/guards';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { tr } from '@/lib/i18n';
import { StatusBadge } from '@/components/ui/Badge';
import type { ModuleKey } from '@/types';

// REDESIGN v3.1: this route did not exist in the original app — the patched
// Sidebar linked to /[websiteId]/overview and every click 404'd. This page
// is the website home: status, content counts, module quick-links (filtered
// by the same permissions the Sidebar uses) and recently edited pages.

interface OverviewPageProps {
  params: Promise<{ websiteId: string }>;
}

const MODULE_CARDS: Array<{
  label: string;
  desc: string;
  suffix: string;
  icon: React.ReactNode;
  module?: ModuleKey;
}> = [
  { label: 'Editor', desc: 'Edit page sections with live preview', suffix: 'editor', icon: <PenSquare size={18} />, module: 'pages' },
  { label: 'Pages', desc: 'Create, order and organise pages', suffix: 'pages', icon: <FileText size={18} />, module: 'pages' },
  { label: 'Blog', desc: 'Posts, categories and tags', suffix: 'blog', icon: <BookOpen size={18} />, module: 'blog' },
  { label: 'Media', desc: 'Images and files for this site', suffix: 'media', icon: <ImageIcon size={18} />, module: 'media' },
  { label: 'Navigation', desc: 'Header and footer menus', suffix: 'navigation', icon: <Menu size={18} />, module: 'navigation' },
  { label: 'Theme', desc: 'Colours, fonts and button style', suffix: 'theme', icon: <Palette size={18} />, module: 'theme' },
  { label: 'Forms', desc: 'Forms and their submissions', suffix: 'forms', icon: <FileInput size={18} />, module: 'forms' },
  { label: 'SEO', desc: 'Titles, descriptions and redirects', suffix: 'seo', icon: <Search size={18} />, module: 'seo' },
  { label: 'Contact', desc: 'Locations shown on the site', suffix: 'contact', icon: <MapPin size={18} />, module: 'contact' },
];

export default async function WebsiteOverviewPage({ params }: OverviewPageProps) {
  const { websiteId: rawWebsiteId } = await params;
  const websiteId = parsePositiveSafeInteger(rawWebsiteId);
  if (!websiteId) notFound();

  const ctx = await getWebsiteContext(websiteId);
  if (!ctx) redirect('/');
  const { website, permissions, canPublish } = ctx;
  const readOnly = ctx.user.role === 'SUPER_ADMIN';

  const [pageTotal, pagePublished, postTotal, mediaTotal, unreadSubmissions, latestVersion, recentPages, sectionTotal] =
    await Promise.all([
      db.page.count({ where: { websiteId } }),
      db.page.count({ where: { websiteId, status: 'PUBLISHED' } }),
      db.post.count({ where: { websiteId } }),
      db.mediaAsset.count({ where: { websiteId } }),
      db.formSubmission.count({ where: { isRead: false, form: { websiteId } } }),
      db.publishVersion.findFirst({
        where: { websiteId },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true, publishedAt: true, note: true },
      }),
      db.page.findMany({
        where: { websiteId },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: { id: true, title: true, isHome: true, status: true, updatedAt: true },
      }),
      db.section.count({ where: { websiteId } }),
    ]);

  const visibleCards = MODULE_CARDS.filter((c) => {
    if (!permissions || !c.module) return true;
    return permissions[c.module] !== 'NONE';
  });
  const levelOf = (m?: ModuleKey): string | null => {
    if (!m) return null;
    if (readOnly) return 'VIEW';
    if (!permissions) return null;
    const p = permissions[m];
    return p === 'VIEW' ? 'VIEW' : null;
  };

  const stats = [
    { label: 'Pages', value: pageTotal, sub: `${pagePublished} published` },
    { label: 'Sections', value: sectionTotal, sub: 'across all pages' },
    { label: 'Blog posts', value: postTotal, sub: 'drafts + published' },
    { label: 'Media files', value: mediaTotal, sub: 'images & uploads' },
    { label: 'Unread submissions', value: unreadSubmissions, sub: 'form responses' },
    { label: 'Published version', value: latestVersion ? `v${latestVersion.versionNumber}` : '—', sub: latestVersion ? latestVersion.publishedAt.toLocaleString() : 'never published' },
  ];

  return (
    <div className="p-4 sm:p-8">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">{website.name}</h1>
            <StatusBadge status={website.status} />
            {readOnly && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                <Eye size={12} /> Read-only support view
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-gray-500">
            {website.siteUrl ?? 'No public URL set yet'}
            {' · '}Default language: {website.defaultLanguage.toUpperCase()}
            {' · '}Updated {website.updatedAt.toLocaleString()}
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href={`/${websiteId}/settings`}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <Settings size={15} /> Website settings
          </Link>
          {canPublish ? (
            <Link
              href={`/${websiteId}/publishing`}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white hover:bg-indigo-500"
            >
              <Upload size={15} /> Publish
            </Link>
          ) : (
            <span className="inline-flex h-9 cursor-not-allowed items-center gap-2 rounded-lg bg-gray-100 px-3 text-sm font-medium text-gray-400" title="You don't have publish permission">
              <Lock size={15} /> Publish
            </span>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{s.label}</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">{s.value}</p>
            <p className="mt-0.5 truncate text-xs text-gray-500">{s.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Module quick links */}
        <section className="lg:col-span-2">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-gray-400">Manage this website</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {visibleCards.map((c) => {
              const level = levelOf(c.module);
              return (
                <Link
                  key={c.suffix}
                  href={`/${websiteId}/${c.suffix}`}
                  className="group rounded-xl border border-gray-200 bg-white p-4 transition-shadow hover:shadow-md"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-indigo-100">
                      {c.icon}
                    </span>
                    <span className="font-semibold text-gray-900">{c.label}</span>
                    {level === 'VIEW' && (
                      <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">VIEW</span>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-gray-500">{c.desc}</p>
                </Link>
              );
            })}
            {visibleCards.length === 0 && (
              <p className="rounded-xl border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500">
                You don’t have access to any modules on this website yet. Ask the account owner to grant access.
              </p>
            )}
          </div>
        </section>

        {/* Recently edited pages */}
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-gray-400">Recently edited pages</h2>
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            {recentPages.length === 0 ? (
              <p className="p-4 text-sm text-gray-500">No pages yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {recentPages.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-gray-900">
                        {tr(p.title, website.defaultLanguage, website.defaultLanguage) || 'Untitled'}
                        {p.isHome && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">HOME</span>}
                      </span>
                      <span className="block text-xs text-gray-400">
                        {p.status} · edited {p.updatedAt.toLocaleString()}
                      </span>
                    </span>
                    <Link
                      href={`/${websiteId}/editor/${p.id}`}
                      className="shrink-0 rounded-md bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      {levelOf('pages') === 'VIEW' ? 'View' : 'Edit'}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {latestVersion?.note && (
            <p className="mt-3 rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-500">
              Last publish note: <span className="font-medium text-gray-700">{latestVersion.note}</span>
            </p>
          )}
        </section>
      </div>

      {/* Languages is owner-only, like in the Sidebar */}
      {!permissions && (
        <p className="mt-6 text-sm text-gray-400">
          <Globe size={13} className="mr-1 inline" />
          Languages are managed from the Sidebar → Languages (account owner only).
        </p>
      )}
    </div>
  );
}
