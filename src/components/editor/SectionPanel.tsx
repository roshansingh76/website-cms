'use client';

import React from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { clsx } from 'clsx';
import { GripVertical, Eye, EyeOff, Trash2, Plus, Copy, ChevronUp, ChevronDown } from 'lucide-react';

export interface SectionItem {
  id: number;
  sectionTypeKey: string;
  variant: string;
  visible: boolean;
  order: number;
  savedSectionId?: number | null;
  unsupported?: boolean;
}

export interface SectionPanelProps {
  sections: SectionItem[];
  onReorder: (ids: number[]) => void;
  onDelete: (id: number) => void;
  onAdd: () => void;
  onSelect: (id: number) => void;
  selectedId?: number;
  /** Optional: when provided, the eye button toggles section visibility. */
  onToggleVisibility?: (id: number) => void;
  /** Optional: when provided, a duplicate button is shown. */
  onDuplicate?: (id: number) => void;
}

interface SortableRowProps {
  section: SectionItem;
  isSelected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onToggleVisibility?: () => void;
  onDuplicate?: () => void;
  /** REDESIGN v4.1: button reorder fallback (drag alone was unreliable). */
  onMove?: (dir: -1 | 1) => void;
  isFirst?: boolean;
  isLast?: boolean;
}

function SortableRow({ section, isSelected, onSelect, onDelete, onToggleVisibility, onDuplicate, onMove, isFirst, isLast }: SortableRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: section.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={clsx(
        'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors',
        isDragging ? 'z-10 border-blue-300 bg-blue-50 shadow-md' : 'border-transparent',
        isSelected
          ? 'border-blue-500 bg-blue-50'
          : 'hover:border-gray-200 hover:bg-gray-50',
      )}
      onClick={onSelect}
    >
      {/* Drag handle */}
      <span
        {...attributes}
        {...listeners}
        className="-ml-1 cursor-grab touch-none p-1 text-gray-400 active:cursor-grabbing"
        onClick={(e) => e.stopPropagation()}
        aria-label="Drag to reorder"
      >
        <GripVertical size={16} />
      </span>

      {/* REDESIGN v4.1: move up/down buttons */}
      {onMove && (
        <span className="flex flex-col" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            disabled={isFirst}
            onClick={() => onMove(-1)}
            className="rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30"
            title="Move section up"
            aria-label="Move section up"
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            disabled={isLast}
            onClick={() => onMove(1)}
            className="rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30"
            title="Move section down"
            aria-label="Move section down"
          >
            <ChevronDown size={14} />
          </button>
        </span>
      )}

      {/* Section info */}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium capitalize text-gray-800">
          {section.sectionTypeKey.replace(/_/g, ' ')}
          {section.unsupported && <span className="ml-1 text-xs font-normal text-amber-600" title="Not supported by this template">unsupported</span>}
        </p>
        <p className="truncate text-xs text-gray-400">{section.variant}</p>
      </div>

      {/* Visibility toggle (falls back to display-only) */}
      {onToggleVisibility ? (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onToggleVisibility(); }}
          className={section.visible ? 'text-gray-400 hover:text-gray-600' : 'text-gray-300 hover:text-gray-500'}
          title={section.visible ? 'Hide section' : 'Show section'}
          aria-label={section.visible ? 'Hide section' : 'Show section'}
        >
          {section.visible ? <Eye size={15} /> : <EyeOff size={15} />}
        </button>
      ) : (
        <span className={section.visible ? 'text-gray-400' : 'text-gray-300'} title={section.visible ? 'Visible' : 'Hidden'}>
          {section.visible ? <Eye size={15} /> : <EyeOff size={15} />}
        </span>
      )}

      {/* Duplicate */}
      {onDuplicate && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onDuplicate(); }}
          className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          aria-label="Duplicate section"
          title="Duplicate section"
        >
          <Copy size={15} />
        </button>
      )}

      {/* Delete */}
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        className="rounded p-0.5 text-gray-400 hover:bg-red-50 hover:text-red-500"
        aria-label="Delete section"
      >
        <Trash2 size={15} />
      </button>
    </div>
  );
}

export function SectionPanel({
  sections,
  onReorder,
  onDelete,
  onAdd,
  onSelect,
  selectedId,
  onToggleVisibility,
  onDuplicate,
}: SectionPanelProps) {
  // REDESIGN v4.1: 4px activation distance so row clicks still select cleanly
  // while drags start reliably; up/down buttons (below) work everywhere.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const sorted = [...sections].sort((a, b) => a.order - b.order);
  const ids = sorted.map((s) => s.id);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = ids.indexOf(Number(active.id));
    const newIndex = ids.indexOf(Number(over.id));
    const reordered = arrayMove(ids, oldIndex, newIndex);
    onReorder(reordered);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-gray-700">Sections</h2>
        <button
          onClick={onAdd}
          className="flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
        >
          <Plus size={14} />
          Add
        </button>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
            {sorted.map((section, i) => (
              <SortableRow
                key={section.id}
                section={section}
                isSelected={section.id === selectedId}
                onSelect={() => onSelect(section.id)}
                onDelete={() => onDelete(section.id)}
                onToggleVisibility={onToggleVisibility ? () => onToggleVisibility(section.id) : undefined}
                onDuplicate={onDuplicate ? () => onDuplicate(section.id) : undefined}
                isFirst={i === 0}
                isLast={i === sorted.length - 1}
                onMove={(dir) => {
                  const target = i + dir;
                  if (target < 0 || target >= ids.length) return;
                  onReorder(arrayMove(ids, i, target));
                }}
              />
            ))}
            {sorted.length === 0 && (
              <p className="py-6 text-center text-sm text-gray-400">
                No sections yet. Add one to get started.
              </p>
            )}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
