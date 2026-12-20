import React from 'react';
import { redirect } from 'next/navigation';
import { db } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/guards';
import { Sidebar } from '@/components/ui/Sidebar';
import { TopBar } from '@/components/ui/TopBar';

// REDESIGN: the original admin layout was a bare top strip showing only the
// email address — no sidebar, no user menu, and NO SIGN OUT anywhere.
// Now it uses the same app shell as the rest of the product: Sidebar
// (platform nav + read-only client websites + user footer with Sign out)
// and TopBar (user menu with Sign out). Role is re-checked against the DB.
export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.role !== 'SUPER_ADMIN') redirect('/');

  const websites = await db.website.findMany({
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  const sidebar = (
    <Sidebar
      user={{ name: user.name, email: user.email, role: user.role }}
      tenantName="Platform Admin"
      websites={websites}
    />
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#f6f7f9]">
      <div className="hidden shrink-0 lg:block">{sidebar}</div>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          user={{ name: user.name, email: user.email, role: user.role }}
          title="Platform admin"
          subtitle="Super Admin console"
          sidebarNav={sidebar}
        />
        <main className="mx-auto w-full max-w-7xl flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
