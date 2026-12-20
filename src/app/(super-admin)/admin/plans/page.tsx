'use client';

import React, { useState, useEffect } from 'react';
import { listPlans, createPlan, updatePlan } from '@/actions/super-admin';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Plus, PenSquare } from 'lucide-react';

interface PlanRow {
  id: number;
  name: string;
  price: number;
  maxWebsites: number;
  maxPagesPerSite: number;
  maxStorageMb: number;
  maxSubUsers: number;
}

interface DraftPlan {
  id?: number;
  name: string;
  price: number;
  maxWebsites: number;
  maxPagesPerSite: number;
  maxStorageMb: number;
  maxSubUsers: number;
}

const DEFAULT_DRAFT: DraftPlan = {
  name: '',
  price: 0,
  maxWebsites: 5,
  maxPagesPerSite: 20,
  maxStorageMb: 1024,
  maxSubUsers: 3,
};

export default function PlansPage() {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<DraftPlan>(DEFAULT_DRAFT);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    listPlans().then((result) => {
      if (result.success) setPlans((result.data ?? []) as PlanRow[]);
    });
  }, []);

  function openCreate() {
    setDraft(DEFAULT_DRAFT);
    setModalOpen(true);
  }

  function openEdit(plan: PlanRow) {
    setDraft({ ...plan });
    setModalOpen(true);
  }

  async function handleSave() {
    setLoading(true);
    try {
      if (draft.id) {
        await updatePlan(draft.id, draft);
      } else {
        await createPlan({ ...draft, features: [] });
      }
      const result = await listPlans();
      if (result.success) setPlans((result.data ?? []) as PlanRow[]);
      setModalOpen(false);
    } finally {
      setLoading(false);
    }
  }

  function field(key: keyof DraftPlan, label: string, type: 'text' | 'number' = 'text') {
    return (
      <Input
        key={key}
        label={label}
        type={type}
        value={String(draft[key] ?? '')}
        onChange={(e) =>
          setDraft((d) => ({
            ...d,
            [key]: type === 'number' ? Number(e.target.value) : e.target.value,
          }))
        }
      />
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Plans</h1>
        <Button onClick={openCreate}>
          <Plus size={16} />
          New plan
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Price ($/mo)</th>
              <th className="px-4 py-3">Websites</th>
              <th className="px-4 py-3">Pages/site</th>
              <th className="px-4 py-3">Storage (MB)</th>
              <th className="px-4 py-3">Sub-users</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {plans.map((plan) => (
              <tr key={plan.id} className="border-b border-gray-100 hover:bg-gray-50">
                <td className="px-4 py-3 font-medium text-gray-900">{plan.name}</td>
                <td className="px-4 py-3 text-gray-600">${plan.price}</td>
                <td className="px-4 py-3 text-gray-600">{plan.maxWebsites}</td>
                <td className="px-4 py-3 text-gray-600">{plan.maxPagesPerSite}</td>
                <td className="px-4 py-3 text-gray-600">{plan.maxStorageMb}</td>
                <td className="px-4 py-3 text-gray-600">{plan.maxSubUsers}</td>
                <td className="px-4 py-3">
                  <Button size="sm" variant="ghost" onClick={() => openEdit(plan)}>
                    <PenSquare size={14} />
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
            {plans.length === 0 && (
              <tr>
                <td colSpan={7} className="py-8 text-center text-gray-400">
                  No plans yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={draft.id ? 'Edit plan' : 'New plan'}
      >
        <div className="space-y-4">
          {field('name', 'Plan name')}
          {field('price', 'Price ($ per month)', 'number')}
          {field('maxWebsites', 'Max websites', 'number')}
          {field('maxPagesPerSite', 'Max pages per site', 'number')}
          {field('maxStorageMb', 'Max storage (MB)', 'number')}
          {field('maxSubUsers', 'Max sub-users', 'number')}
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button loading={loading} onClick={handleSave}>
              Save
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
