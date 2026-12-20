import React from 'react';
import { listTenants, getPlatformOverview } from '@/actions/super-admin';

interface StatCard {
  label: string;
  value: string | number;
  note?: string;
}

export default async function AdminOverviewPage() {
  const result = await listTenants({ page: 1, pageSize: 1000 });
  const tenants = result.success ? (result.data ?? []) : [];
  const overviewResult = await getPlatformOverview();
  const overview = overviewResult.success ? overviewResult.data : null;

  const total = tenants.length;
  const active = tenants.filter((t) => t.status === 'ACTIVE').length;
  const suspended = tenants.filter((t) => t.status === 'SUSPENDED').length;

  const stats: StatCard[] = [
    { label: 'Total clients', value: overview?.clients ?? total },
    { label: 'Active', value: overview?.activeClients ?? active },
    { label: 'Suspended', value: overview?.suspendedClients ?? suspended },
    {
      label: 'Total websites',
      value: overview?.websites ?? '—',
      note: overview ? `${overview.publishedWebsites} published` : undefined,
    },
  ];

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Platform overview</h1>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm"
          >
            <p className="mb-1 text-sm text-gray-500">{stat.label}</p>
            <p className="text-3xl font-bold text-gray-900">{stat.value}</p>
            {stat.note && <p className="mt-1 text-xs text-gray-400">{stat.note}</p>}
          </div>
        ))}
      </div>

      {overview && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-500">
              Storage by client
            </h2>
            {overview.storageByTenant.length === 0 ? (
              <p className="text-sm text-gray-400">No clients yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {overview.storageByTenant.map((row) => (
                  <li key={row.tenantId} className="flex items-center justify-between gap-3">
                    <span className="truncate text-gray-700">{row.tenantName}</span>
                    <span className="text-gray-500">
                      {(row.usedBytes / 1024 / 1024).toFixed(1)} / {(row.limitBytes / 1024 / 1024).toFixed(0)} MB
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-500">
              Scheduled publishes
            </h2>
            <p className="text-sm text-gray-600">
              Failed scheduled publishes: <span className="font-semibold text-gray-900">{overview.failedScheduledPublishes}</span>
            </p>
            <p className="mt-1 text-xs text-gray-400">
              The runner (POST /api/cron/publishes) retries due jobs and marks failures here.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
