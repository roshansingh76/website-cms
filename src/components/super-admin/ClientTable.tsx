'use client';

// REDESIGN FIX: the original compared Tenant.status against the lowercase
// string 'active', but the Prisma enum is ACTIVE / SUSPENDED — so the action
// button always rendered "Activate" and the badge style was always wrong.
// Status checks now use the enum values. Props/handlers unchanged; the parent
// (AdminClients) now actually passes onView/onToggleStatus (they were
// previously never supplied, so both buttons were dead).
import React from 'react';
import { formatDistanceToNow } from 'date-fns';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ExternalLink, ToggleLeft, ToggleRight } from 'lucide-react';

export interface TenantRow {
  id: number;
  name: string;
  status: string;
  plan: { name: string };
  _count: { users: number; websites: number };
  createdAt: Date;
}

export interface ClientTableProps {
  tenants: TenantRow[];
  onView?: (id: number) => void;
  onToggleStatus?: (id: number, currentStatus: string) => void;
}

export function ClientTable({ tenants, onView, onToggleStatus }: ClientTableProps) {
  if (tenants.length === 0) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white px-6 py-12 text-center text-sm text-gray-400">
        No clients found.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              {['Name', 'Plan', 'Status', 'Websites', 'Users', 'Created', 'Actions'].map(
                (col) => (
                  <th
                    key={col}
                    scope="col"
                    className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
                  >
                    {col}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white">
            {tenants.map((tenant) => {
              const isActive = tenant.status === 'ACTIVE';
              return (
                <tr key={tenant.id} className="hover:bg-gray-50">
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-gray-900">
                    {tenant.name}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                    {tenant.plan.name}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <StatusBadge status={tenant.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                    {tenant._count.websites}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                    {tenant._count.users}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                    {formatDistanceToNow(new Date(tenant.createdAt), { addSuffix: true })}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onView?.(tenant.id)}
                        aria-label={`View ${tenant.name}`}
                      >
                        <ExternalLink size={14} />
                        View
                      </Button>
                      <Button
                        size="sm"
                        variant={isActive ? 'ghost' : 'secondary'}
                        onClick={() => onToggleStatus?.(tenant.id, tenant.status)}
                        aria-label={
                          isActive
                            ? `Suspend ${tenant.name}`
                            : `Activate ${tenant.name}`
                        }
                      >
                        {isActive ? (
                          <>
                            <ToggleRight size={14} className="text-green-500" />
                            Suspend
                          </>
                        ) : (
                          <>
                            <ToggleLeft size={14} className="text-gray-400" />
                            Activate
                          </>
                        )}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
