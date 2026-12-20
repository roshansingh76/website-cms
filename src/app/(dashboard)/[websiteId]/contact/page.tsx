'use client';

import React, { useState, useEffect } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { listLocations, createLocation, updateLocation, deleteLocation } from '@/actions/contact';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Plus, PenSquare, Trash2 } from 'lucide-react';

interface ContactPageProps {
  params: Promise<{ websiteId: string }>;
}

interface DraftLocation {
  id?: number;
  name: string;
  address: string;
  phone: string;
  email: string;
}

export default function ContactPage({ params }: ContactPageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [locations, setLocations] = useState<
    Array<{ id: number; name: unknown; address: unknown; phones: string[]; emails: string[] }>
  >([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<DraftLocation>({ name: '', address: '', phone: '', email: '' });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    params.then(async ({ websiteId: wId }) => {
      const id = parsePositiveSafeInteger(wId);
      setWebsiteId(id);
      if (!id) return;
      const result = await listLocations(id);
      if (result.success) {
        setLocations(
          (result.data ?? []).map((loc) => ({
            id: loc.id,
            name: loc.name,
            address: loc.address,
            phones: Array.isArray(loc.phones) ? (loc.phones as string[]) : [],
            emails: Array.isArray(loc.emails) ? (loc.emails as string[]) : [],
          })),
        );
      }
    });
  }, [params]);

  function openCreate() {
    setDraft({ name: '', address: '', phone: '', email: '' });
    setModalOpen(true);
  }

  function openEdit(loc: (typeof locations)[number]) {
    setDraft({
      id: loc.id,
      name: typeof loc.name === 'object' ? (loc.name as Record<string, string>).en ?? '' : String(loc.name ?? ''),
      address: typeof loc.address === 'object' ? (loc.address as Record<string, string>).en ?? '' : String(loc.address ?? ''),
      phone: loc.phones[0] ?? '',
      email: loc.emails[0] ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave() {
    if (!websiteId) return;
    setLoading(true);
    try {
      const payload = {
        name: { en: draft.name },
        address: { en: draft.address },
        phones: draft.phone ? [draft.phone] : [],
        emails: draft.email ? [draft.email] : [],
        isPrimary: false,
        order: 0,
      };
      if (draft.id) {
        await updateLocation(draft.id, payload);
      } else {
        await createLocation(websiteId, payload);
      }
      const result = await listLocations(websiteId);
      if (result.success) setLocations((result.data ?? []).map((loc) => ({
        id: loc.id,
        name: loc.name,
        address: loc.address,
        phones: Array.isArray(loc.phones) ? loc.phones.map(String) : [],
        emails: Array.isArray(loc.emails) ? loc.emails.map(String) : [],
      })));
      setModalOpen(false);
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm('Delete this location?')) return;
    await deleteLocation(id);
    setLocations((prev) => prev.filter((l) => l.id !== id));
  }

  const locName = (loc: (typeof locations)[number]) =>
    typeof loc.name === 'object' ? (loc.name as Record<string, string>).en ?? '(unnamed)' : String(loc.name ?? '(unnamed)');

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Contact &amp; locations</h1>
        <Button onClick={openCreate}>
          <Plus size={16} />
          Add location
        </Button>
      </div>

      <div className="space-y-3">
        {locations.map((loc) => (
          <div
            key={loc.id}
            className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-5 py-4"
          >
            <div>
              <p className="font-semibold text-gray-900">{locName(loc)}</p>
              <p className="text-sm text-gray-500">
                {loc.phones[0] ?? ''} {loc.emails[0] ? `· ${loc.emails[0]}` : ''}
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => openEdit(loc)}>
                <PenSquare size={14} />
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-red-500"
                onClick={() => handleDelete(loc.id)}
              >
                <Trash2 size={14} />
              </Button>
            </div>
          </div>
        ))}
        {locations.length === 0 && (
          <div className="rounded-lg border border-dashed border-gray-300 py-10 text-center text-sm text-gray-400">
            No locations yet.
          </div>
        )}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={draft.id ? 'Edit location' : 'Add location'}
      >
        <div className="space-y-4">
          <Input
            label="Name"
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
          <Input
            label="Address"
            value={draft.address}
            onChange={(e) => setDraft((d) => ({ ...d, address: e.target.value }))}
          />
          <Input
            label="Phone"
            type="tel"
            value={draft.phone}
            onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
          />
          <Input
            label="Email"
            type="email"
            value={draft.email}
            onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
          />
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
