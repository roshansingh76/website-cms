'use client';

import React, { useState, useEffect } from 'react';
import { updateForm, getForm } from '@/actions/forms';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { GripVertical, Plus, Trash2 } from 'lucide-react';
import { parsePositiveSafeInteger } from '@/lib/ids';

interface FormBuilderPageProps {
  params: Promise<{ websiteId: string; formId: string }>;
}

type FieldType = 'text' | 'email' | 'tel' | 'number' | 'date' | 'file' | 'textarea' | 'select' | 'checkbox' | 'radio';

interface DraftField {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** One option per line, for select/radio/checkbox fields. */
  optionsText: string;
}

const FIELD_TYPES: FieldType[] = ['text', 'email', 'tel', 'number', 'date', 'file', 'textarea', 'select', 'checkbox', 'radio'];
const CHOICE_TYPES: FieldType[] = ['select', 'checkbox', 'radio'];

export default function FormBuilderPage({ params }: FormBuilderPageProps) {
  const [formId, setFormId] = useState<number | null>(null);
  const [formName, setFormName] = useState('');
  const [fields, setFields] = useState<DraftField[]>([]);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    params.then(async ({ formId: fId }) => {
      const id = parsePositiveSafeInteger(fId);
      setFormId(id);
      if (!id) return;
      const result = await getForm(id);
      if (!result.success || !result.data) return;
      setFormName(result.data.name ?? '');
      const stored = (result.data.fields ?? []) as unknown as Array<{
        id?: string;
        label?: unknown;
        type?: string;
        required?: boolean;
        options?: unknown;
      }>;
      setFields(
        stored.map((f, i) => {
          const label =
            f.label && typeof f.label === 'object'
              ? String((f.label as Record<string, unknown>).en ?? '')
              : String(f.label ?? '');
          let optionsText = '';
          if (Array.isArray(f.options)) {
            optionsText = (f.options as unknown[])
              .map((o) =>
                typeof o === 'string'
                  ? o
                  : String((o as { label?: { en?: string } })?.label?.en ?? (o as { value?: string })?.value ?? ''),
              )
              .filter(Boolean)
              .join('\n');
          }
          return {
            id: f.id ?? `field_${i + 1}`,
            label,
            // Stored canonical type is "phone"; the builder historically used "tel".
            type: (f.type === 'phone' ? 'tel' : f.type ?? 'text') as FieldType,
            required: Boolean(f.required),
            optionsText,
          };
        }),
      );
    });
  }, [params]);

  function addField() {
    setFields((prev) => [
      ...prev,
      { id: `field_${Date.now()}`, label: 'New field', type: 'text', required: false, optionsText: '' },
    ]);
  }

  async function handleSave() {
    if (!formId) return;
    setLoading(true);
    setSaved(false);
    try {
      await updateForm(formId, {
        name: formName,
        fields: fields.map((f) => ({
          label: { en: f.label },
          type: f.type,
          required: f.required,
          ...(CHOICE_TYPES.includes(f.type)
            ? { options: f.optionsText.split('\n').map((s) => s.trim()).filter(Boolean) }
            : {}),
        })),
      });
      setSaved(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Form builder</h1>
        <div className="flex items-center gap-3">
          {saved && <span className="text-sm text-green-600">Saved</span>}
          <Button loading={loading} onClick={handleSave}>
            Save form
          </Button>
        </div>
      </div>

      <div className="mb-6 max-w-sm">
        <Input
          label="Form name"
          value={formName}
          onChange={(e) => setFormName(e.target.value)}
        />
      </div>

      <div className="max-w-2xl space-y-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-700">Fields</h2>
          <Button size="sm" variant="secondary" onClick={addField}>
            <Plus size={14} />
            Add field
          </Button>
        </div>

        {fields.map((field, i) => (
          <div
            key={field.id}
            className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3"
          >
            <GripVertical size={16} className="shrink-0 cursor-grab text-gray-400" />

            <div className="flex flex-1 flex-wrap gap-3">
              <div className="min-w-40 flex-1">
                <Input
                  label="Label"
                  value={field.label}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                    )
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-sm font-medium text-gray-700">Type</label>
                <select
                  value={field.type}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((x, j) =>
                        j === i ? { ...x, type: e.target.value as FieldType } : x,
                      ),
                    )
                  }
                  className="h-10 rounded-md border border-gray-300 px-3 text-sm"
                >
                  {FIELD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end pb-0.5">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) =>
                      setFields((prev) =>
                        prev.map((x, j) =>
                          j === i ? { ...x, required: e.target.checked } : x,
                        ),
                      )
                    }
                    className="h-4 w-4 rounded text-blue-600"
                  />
                  Required
                </label>
              </div>

              {CHOICE_TYPES.includes(field.type) && (
                <div className="flex w-full flex-col gap-1">
                  <label className="text-sm font-medium text-gray-700">Options (one per line)</label>
                  <textarea
                    value={field.optionsText}
                    onChange={(e) =>
                      setFields((prev) =>
                        prev.map((x, j) => (j === i ? { ...x, optionsText: e.target.value } : x)),
                      )
                    }
                    rows={3}
                    placeholder={'Option A\nOption B'}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setFields((prev) => prev.filter((_, j) => j !== i))}
              className="shrink-0 rounded p-1 text-gray-400 hover:text-red-500"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}

        {fields.length === 0 && (
          <div className="rounded-lg border border-dashed border-gray-300 py-8 text-center text-sm text-gray-400">
            No fields yet. Add a field to get started.
          </div>
        )}
      </div>
    </div>
  );
}
