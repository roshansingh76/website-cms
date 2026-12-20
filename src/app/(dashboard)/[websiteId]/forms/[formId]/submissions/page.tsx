import React from 'react';
import { getFormSubmissions, exportSubmissions } from '@/actions/forms';
import { Button } from '@/components/ui/Button';
import { Download } from 'lucide-react';
import { format } from 'date-fns';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { notFound } from 'next/navigation';

interface SubmissionsPageProps {
  params: Promise<{ websiteId: string; formId: string }>;
}

export default async function SubmissionsPage({ params }: SubmissionsPageProps) {
  const { formId: rawFormId } = await params;
  const formId = parsePositiveSafeInteger(rawFormId);
  if (!formId) notFound();

  if (!formId) notFound();
  const numericFormId = formId;
  const result = await getFormSubmissions(numericFormId, { page: 1, pageSize: 50 });
  const submissions = result.success ? (result.data ?? []) : [];

  async function handleExport() {
    'use server';
    await exportSubmissions(numericFormId);
  }

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Submissions</h1>
        <form action={handleExport}>
          <Button type="submit" variant="secondary" size="sm">
            <Download size={15} />
            Export CSV
          </Button>
        </form>
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Values</th>
            </tr>
          </thead>
          <tbody>
            {submissions.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-8 text-center text-gray-400">
                  No submissions yet.
                </td>
              </tr>
            ) : (
              submissions.map((sub) => (
                <tr
                  key={sub.id}
                  className={`border-b border-gray-100 hover:bg-gray-50 ${
                    !sub.isRead ? 'font-medium' : ''
                  }`}
                >
                  <td className="px-4 py-3 text-gray-500">
                    {format(sub.submittedAt, 'dd MMM yyyy HH:mm')}
                  </td>
                  <td className="px-4 py-3">
                    {sub.isRead ? (
                      <span className="text-gray-400">Read</span>
                    ) : (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700">
                        New
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <details>
                      <summary className="cursor-pointer text-blue-600 hover:underline">
                        View
                      </summary>
                      <pre className="mt-2 max-w-lg overflow-auto rounded bg-gray-50 p-2 text-xs text-gray-700">
                        {JSON.stringify(sub.values, null, 2)}
                      </pre>
                    </details>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
