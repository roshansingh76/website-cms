import React from 'react';
import { listTenants } from '@/actions/super-admin';
import { db } from '@/lib/prisma';
import { AdminClients } from '@/components/super-admin/AdminClients';

// REDESIGN: now renders the interactive AdminClients component (Create
// client modal + wired View/Suspend actions) instead of a static table with
// dead buttons. Plans are loaded here so the create form can offer them.
export default async function ClientsPage() {
  const [result, plans] = await Promise.all([
    listTenants({ page: 1, pageSize: 100 }),
    db.plan.findMany({
      // NOTE: no `price` here on purpose — selecting a field the deployed
      // DB/generated client doesn't have yet throws
      // "Invalid prisma.plan.findMany() invocation: Unknown field `price`"
      // and breaks this page. Price is managed on the Plans page and
      // read via listPlans() (full-row select), which is safe either way.
      select: { id: true, name: true, maxWebsites: true, maxSubUsers: true },
      orderBy: { name: 'asc' },
    }),
  ]);
  const tenants = result.success ? (result.data ?? []) : [];

  const rows = tenants.map((t) => ({
    id: t.id,
    name: t.name,
    status: t.status,
    plan: { name: (t as unknown as { plan?: { name: string } }).plan?.name ?? '—' },
    _count: {
      users: (t as unknown as { _count?: { users?: number } })._count?.users ?? 0,
      websites: (t as unknown as { _count?: { websites?: number } })._count?.websites ?? 0,
    },
    createdAt: t.createdAt,
  }));

  return <AdminClients tenants={rows} plans={plans} />;
}
