import React from 'react';
import Link from 'next/link';
import { listForms } from '@/actions/forms';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Plus, Settings } from 'lucide-react';

interface FormsPageProps {
  params: Promise<{ websiteId: string }>;
}

export default async function FormsPage({ params }: FormsPageProps) {
  const { websiteId: rawWebsiteId } = await params;
  const websiteId = parsePositiveSafeInteger(rawWebsiteId);
  if (!websiteId) notFound();

  const result = await listForms(websiteId);
  const forms = result.success ? (result.data ?? []) : [];

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Forms</h1>
        <Button>
          <Plus size={16} />
          New form
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
              <th className="px-4 py-3">Form name</th>
              <th className="px-4 py-3">Submissions</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {forms.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-8 text-center text-gray-400">
                  No forms yet.
                </td>
              </tr>
            ) : (
              forms.map((form) => (
                <tr key={form.id} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">{form.name}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {(form as unknown as { _count?: { submissions: number } })._count?.submissions ?? '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        as={Link}
                        href={`/${websiteId}/forms/${form.id}/submissions`}
                      >
                        View submissions
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        as={Link}
                        href={`/${websiteId}/forms/${form.id}`}
                      >
                        <Settings size={14} />
                        Edit
                      </Button>
                    </div>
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
