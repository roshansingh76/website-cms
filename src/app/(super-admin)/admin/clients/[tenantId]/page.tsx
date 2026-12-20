import React from 'react';
import { getTenant, suspendTenant, activateTenant } from '@/actions/super-admin';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { notFound } from 'next/navigation';

interface TenantDetailPageProps {
  params: Promise<{ tenantId: string }>;
}

export default async function TenantDetailPage({ params }: TenantDetailPageProps) {
  const { tenantId: rawTenantId } = await params;
  const tenantId = parsePositiveSafeInteger(rawTenantId);
  if (!tenantId) notFound();
  const numericTenantId = tenantId;

  const result = await getTenant(numericTenantId);
  const tenant = result.success ? result.data : null;
  // getTenant includes plan + users + websites beyond the Tenant type.
  const tenantFull = tenant as unknown as {
    plan?: { name: string } | null;
    users?: Array<{ id: number; name: string; email: string; role: string; status?: string | null }>;
    websites?: Array<{ id: number; name: string; status: string }>;
  } | null;

  async function handleSuspend() {
    'use server';
    await suspendTenant(numericTenantId);
  }

  async function handleActivate() {
    'use server';
    await activateTenant(numericTenantId);
  }

  if (!tenant) {
    return (
      <div className="py-12 text-center text-gray-500">
        Tenant not found.
      </div>
    );
  }

  const isSuspended = tenant.status === 'SUSPENDED';

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{tenant.name}</h1>
          <StatusBadge status={tenant.status} />
        </div>
        <form action={isSuspended ? handleActivate : handleSuspend}>
          <Button type="submit" variant={isSuspended ? 'primary' : 'destructive'}>
            {isSuspended ? 'Activate account' : 'Suspend account'}
          </Button>
        </form>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Plan info */}
        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Plan
          </h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-500">Plan</dt>
              <dd className="font-mono text-gray-900">{tenantFull?.plan?.name ?? tenant.planId}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Status</dt>
              <dd>
                <StatusBadge status={tenant.status} />
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Created</dt>
              <dd className="text-gray-900">{tenant.createdAt.toLocaleDateString()}</dd>
            </div>
          </dl>
        </section>

        {/* Users */}
        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Users
          </h2>
          {(tenantFull?.users ?? []).length === 0 ? (
            <p className="text-sm text-gray-400">No users.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {(tenantFull?.users ?? []).map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-3">
                  <span className="truncate text-gray-900">
                    {u.name} <span className="text-gray-400">({u.email})</span>
                  </span>
                  <span className="shrink-0 rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{u.role}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Websites */}
        <section className="rounded-lg border border-gray-200 bg-white p-5 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Websites
          </h2>
          {(tenantFull?.websites ?? []).length === 0 ? (
            <p className="text-sm text-gray-400">No websites yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {(tenantFull?.websites ?? []).map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-3">
                  <span className="truncate text-gray-900">{w.name}</span>
                  <StatusBadge status={w.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
