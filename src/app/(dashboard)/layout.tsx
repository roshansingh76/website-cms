import React from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@/lib/prisma';
import { getCurrentUser, getWebsiteContext, numId } from '@/lib/guards';
import { Sidebar } from '@/components/ui/Sidebar';
import { TopBar } from '@/components/ui/TopBar';

// ── REDESIGN v2: SINGLE app shell ────────────────────────────────────────────
// Your route tree nests layouts: (dashboard)/layout wraps
// (dashboard)/[websiteId]/layout. In v1 both rendered a full shell
// (Sidebar + TopBar), producing the doubled sidebar/topbar you saw.
// Now THIS layout is the only place that renders chrome. It branches on the
// middleware-provided x-pathname header (now correctly set as a *request*
// header — see middleware.ts):
//   /:websiteId/...  → website shell (Sidebar with that site's modules +
//                      permissions, TopBar titled with the website)
//   everything else  → account shell (dashboard / settings / new-website)
// The nested [websiteId]/layout.tsx is pass-through validation only.
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const pathname = (await headers()).get('x-pathname') ?? '/';
  const websiteMatch = pathname.match(/^\/(\d+)(\/|$)/);
  const websiteId = websiteMatch ? Number(websiteMatch[1]) : null;

  const tenantId = numId(user.tenantId);
  const [tenant, websites, ctx] = await Promise.all([
    tenantId
      ? db.tenant.findUnique({
          where: { id: tenantId },
          select: { name: true, plan: { select: { name: true } } },
        })
      : Promise.resolve(null),
    user.role === 'CLIENT' && tenantId
      ? db.website.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
      : user.role === 'SUB_USER'
        ? db.siteAccess
            .findMany({ where: { userId: numId(user.id) }, select: { website: { select: { id: true, name: true } } } })
            .then((rows) => rows.map((r) => r.website))
        : Promise.resolve([] as { id: number; name: string }[]),
    // v7.1: website context (per-request cached loaders) runs IN PARALLEL
    // instead of waiting for the tenant/website-list queries to finish.
    websiteId ? getWebsiteContext(websiteId) : Promise.resolve(null),
  ]);

  const sidebarUser = { name: user.name, email: user.email, role: user.role };

  if (websiteId) {
    // ctx already resolved above (parallel).
    if (!ctx) redirect(user.role === 'SUPER_ADMIN' ? '/admin' : '/');
    const sidebar = (
      <Sidebar
        user={sidebarUser}
        tenantName={tenant?.name ?? null}
        planName={tenant?.plan?.name ?? null}
        websiteId={websiteId}
        websiteName={ctx.website.name}
        permissions={ctx.permissions}
        canPublish={ctx.canPublish}
        readOnly={user.role === 'SUPER_ADMIN'}
        websites={websites}
      />
    );
    return (
      <div className="flex h-screen overflow-hidden bg-[#f6f7f9]">
        <div className="hidden shrink-0 lg:block">{sidebar}</div>
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar user={sidebarUser} title={ctx.website.name} subtitle={ctx.website.siteUrl ?? undefined} sidebarNav={sidebar} websites={websites} websiteId={websiteId} permissions={ctx.permissions} canPublish={ctx.canPublish} readOnly={user.role === 'SUPER_ADMIN'} />
          <main className="flex-1 overflow-y-auto scroll-smooth">{children}</main>
        </div>
      </div>
    );
  }

  const sidebar = (
    <Sidebar
      user={sidebarUser}
      tenantName={tenant?.name ?? null}
      planName={tenant?.plan?.name ?? null}
      websites={websites}
    />
  );
  const title =
    pathname.startsWith('/settings') ? 'Account settings'
    : pathname.startsWith('/new-website') ? 'New website'
    : 'Dashboard';

  return (
    <div className="flex h-screen overflow-hidden bg-[#f6f7f9]">
      <div className="hidden shrink-0 lg:block">{sidebar}</div>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar user={sidebarUser} title={title} sidebarNav={sidebar} websites={websites} />
        <main className="flex-1 overflow-y-auto scroll-smooth">{children}</main>
      </div>
    </div>
  );
}
