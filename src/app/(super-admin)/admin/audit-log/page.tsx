import React from 'react';
import { getAuditLog } from '@/actions/super-admin';
import { format } from 'date-fns';

interface AuditLogPageProps {
  searchParams: Promise<{ page?: string }>;
}

export default async function AuditLogPage({ searchParams }: AuditLogPageProps) {
  const { page } = await searchParams;
  const currentPage = Math.max(1, parseInt(page ?? '1', 10));
  const pageSize = 50;

  const result = await getAuditLog({ page: currentPage, pageSize });
  const entries = result.success ? (result.data ?? []) : [];

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Audit log</h1>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Entity</th>
              <th className="px-4 py-3">Before / After</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-gray-400">
                  No audit log entries.
                </td>
              </tr>
            ) : (
              entries.map((entry) => (
                <tr key={entry.id} className="border-b border-gray-100 align-top hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-500">
                    {format(entry.timestamp, 'dd MMM yyyy HH:mm:ss')}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-gray-700">
                    {entry.userId}
                  </td>
                  <td className="px-4 py-3 font-medium text-gray-900">{entry.action}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {entry.entityType}
                    <span className="ml-1 font-mono text-xs text-gray-400">{entry.entityId}</span>
                  </td>
                  <td className="px-4 py-3">
                    <details>
                      <summary className="cursor-pointer text-blue-600 hover:underline">
                        Diff
                      </summary>
                      <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                        {entry.before && (
                          <pre className="overflow-auto rounded bg-red-50 p-2 text-red-800">
                            {JSON.stringify(entry.before, null, 2)}
                          </pre>
                        )}
                        {entry.after && (
                          <pre className="overflow-auto rounded bg-green-50 p-2 text-green-800">
                            {JSON.stringify(entry.after, null, 2)}
                          </pre>
                        )}
                      </div>
                    </details>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="mt-4 flex items-center justify-between text-sm text-gray-500">
        <span>Page {currentPage}</span>
        <div className="flex gap-2">
          {currentPage > 1 && (
            <a
              href={`?page=${currentPage - 1}`}
              className="rounded-md border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
            >
              Previous
            </a>
          )}
          {entries.length === pageSize && (
            <a
              href={`?page=${currentPage + 1}`}
              className="rounded-md border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
            >
              Next
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
