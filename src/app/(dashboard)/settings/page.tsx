import React from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';
import { listMyAuditLog } from '@/actions/access';
import { listWebsites } from '@/actions/websites';
import { ProfileForm } from '@/components/account/ProfileForm';
import { TwoFactorPanel } from '@/components/account/TwoFactorPanel';
import { TeamPanel } from '@/components/account/TeamPanel';

type Tab = 'profile' | '2fa' | 'team' | 'audit';

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'profile', label: 'Profile' },
  { key: '2fa', label: '2FA' },
  { key: 'team', label: 'Team & access' },
  { key: 'audit', label: 'Audit log' },
];

export default async function AccountSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const { tab } = await searchParams;
  const activeTab: Tab =
    tab === '2fa' || tab === 'team' || tab === 'audit' ? tab : 'profile';

  // Fresh record (session claims can be stale after a profile/2FA change).
  const userId = typeof session.user.id === 'number' ? session.user.id : Number(session.user.id);
  const freshUser = Number.isFinite(userId)
    ? await db.user.findUnique({
        where: { id: userId },
        select: { name: true, email: true, twoFactorEnabled: true, role: true },
      })
    : null;

  // Audit log is tenant-scoped and owner-only (actions/access.ts listMyAuditLog).
  let auditRows: Array<{ id: number; action: string; entityType: string; timestamp: Date }> = [];
  if (activeTab === 'audit' && freshUser?.role === 'CLIENT') {
    const result = await listMyAuditLog({ page: 1, pageSize: 50 });
    if (result.success && result.data) auditRows = result.data;
  }

  let websites: Array<{ id: number; name: string }> = [];
  if (activeTab === 'team' && freshUser?.role === 'CLIENT') {
    const result = await listWebsites(true);
    if (result.success && result.data) {
      websites = result.data.map((w) => ({ id: w.id, name: w.name }));
    }
  }

  return (
    <div className="p-8">
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Account settings</h1>

      {/* Tab bar */}
      <div className="mb-6 flex gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <a
            key={t.key}
            href={`?tab=${t.key}`}
            className={`px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === t.key
                ? 'border-b-2 border-blue-600 text-blue-600'
                : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            {t.label}
          </a>
        ))}
      </div>

      {activeTab === 'profile' && (
        <ProfileForm
          initialName={freshUser?.name ?? session.user.name ?? ''}
          email={freshUser?.email ?? session.user.email ?? ''}
        />
      )}

      {activeTab === '2fa' && (
        <TwoFactorPanel userId={userId} initiallyEnabled={Boolean(freshUser?.twoFactorEnabled)} />
      )}

      {activeTab === 'team' &&
        (freshUser?.role === 'CLIENT' ? (
          <TeamPanel websites={websites} />
        ) : (
          <p className="max-w-md text-sm text-gray-500">
            Team management is available to the account owner. Sub-users see only the websites
            and modules they were granted access to.
          </p>
        ))}

      {activeTab === 'audit' && (
        <div>
          {freshUser?.role !== 'CLIENT' ? (
            <p className="text-sm text-gray-500">
              The audit log is available to the account owner.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  <th className="pb-2 pr-4">Timestamp</th>
                  <th className="pb-2 pr-4">Action</th>
                  <th className="pb-2">Entity</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="pt-4 text-center text-gray-400">
                      No audit log entries yet.
                    </td>
                  </tr>
                ) : (
                  auditRows.map((row) => (
                    <tr key={row.id} className="border-b border-gray-100">
                      <td className="py-2 pr-4 text-gray-500">
                        {row.timestamp.toLocaleString()}
                      </td>
                      <td className="py-2 pr-4">{row.action}</td>
                      <td className="py-2">{row.entityType}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
