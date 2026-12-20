import React from 'react';
import { redirect, notFound } from 'next/navigation';
import { getCurrentUser, getWebsiteContext } from '@/lib/guards';
import { parsePositiveSafeInteger } from '@/lib/ids';

// ── REDESIGN v2: PASS-THROUGH layout (renders no chrome) ─────────────────────
// The app shell (Sidebar + TopBar) is rendered ONCE by (dashboard)/layout,
// which branches on the x-pathname header. This nested layout previously
// rendered a second Sidebar/TopBar — the doubled-navigation bug in your
// screenshot. Its only jobs now: 404 bad ids, redirect users who have no
// access to this website, and validate (cached, so no extra queries).
export default async function WebsiteLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ websiteId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { websiteId: rawWebsiteId } = await params;
  const websiteId = parsePositiveSafeInteger(rawWebsiteId);
  if (!websiteId) notFound();

  const ctx = await getWebsiteContext(websiteId);
  if (!ctx) redirect(user.role === 'SUPER_ADMIN' ? '/admin' : '/');

  return <>{children}</>;
}
