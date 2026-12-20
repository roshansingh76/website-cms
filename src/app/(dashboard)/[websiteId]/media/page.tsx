'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Button } from '@/components/ui/Button';
import { Check, Eye, FolderOpen, FolderPlus, ImageOff, Link2, Trash2, Upload } from 'lucide-react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { getMediaLibrary, createMediaFolder, deleteMediaAsset } from '@/actions/media';
import type { MediaAsset, MediaFolder } from '@/generated/prisma';

interface MediaPageProps {
  params: Promise<{ websiteId: string }>;
}

interface StorageInfo {
  usedBytes: number;
  limitBytes: number;
  planName: string;
}

export default function MediaPage({ params }: MediaPageProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<number | null>(null);
  const [folders, setFolders] = useState<MediaFolder[]>([]);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // REDESIGN v3.4: per-asset actions (view / copy URL / delete) + broken-file tracking.
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [brokenIds, setBrokenIds] = useState<number[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (wid: number, folderId: number | null) => {
    const result = await getMediaLibrary(wid, { folderId: folderId ?? 'all' });
    if (!result.success || !result.data) {
      setMessage(result.success ? null : result.error);
      return;
    }
    setAssets(result.data.assets);
    setFolders(result.data.folders);
    setStorage(result.data.storage);
  }, []);

  useEffect(() => {
    params.then(({ websiteId: rawWebsiteId }) => {
      const id = parsePositiveSafeInteger(rawWebsiteId);
      setWebsiteId(id);
      if (id) void load(id, null);
    });
  }, [params, load]);

  useEffect(() => {
    if (websiteId) void load(websiteId, selectedFolder);
  }, [websiteId, selectedFolder, load]);

  async function uploadFiles(files: FileList | File[]) {
    if (!websiteId) return;
    setUploading(true);
    setMessage(null);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append('file', file);
        form.append('websiteId', String(websiteId));
        if (selectedFolder) form.append('folderId', String(selectedFolder));
        const res = await fetch('/api/media/upload', { method: 'POST', body: form });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setMessage(body.error ?? `Upload failed for ${file.name}.`);
          break;
        }
      }
      await load(websiteId, selectedFolder);
    } finally {
      setUploading(false);
    }
  }

  async function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (!websiteId) return;
    await uploadFiles(e.dataTransfer.files);
  }

  async function handleCreateFolder() {
    if (!websiteId) return;
    const name = window.prompt('Folder name');
    if (!name?.trim()) return;
    const result = await createMediaFolder(websiteId, { name: name.trim() });
    if (result.success) await load(websiteId, selectedFolder);
    else setMessage(result.error);
  }

  // REDESIGN v3.4: stored fileType values are 'IMAGE' | 'SVG' | 'PDF' … — the
  // original check `fileType.startsWith('image/')` never matched, so every
  // photo rendered as a text placeholder tile instead of a thumbnail.
  function isImageAsset(asset: MediaAsset): boolean {
    const t = asset.fileType.toLowerCase();
    return t === 'image' || t === 'svg' || t.startsWith('image/');
  }

  function usageKindLabel(kind: string): string {
    const map: Record<string, string> = {
      'website-logo-light': 'light logo',
      'website-logo-dark': 'dark logo',
      'website-favicon': 'favicon',
      'post-featured': 'blog cover',
      'post-seo': 'blog SEO image',
      'page-seo': 'page SEO image',
      'seo-default-share': 'default share image',
      section: 'page section',
      'saved-section': 'saved section',
    };
    return map[kind] ?? kind;
  }

  async function handleCopy(asset: MediaAsset) {
    const absolute = new URL(asset.fileUrl, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopiedId(asset.id);
      setTimeout(() => setCopiedId((cur) => (cur === asset.id ? null : cur)), 1600);
    } catch {
      setMessage(`Copy failed — the file URL is: ${absolute}`);
    }
  }

  async function handleDelete(asset: MediaAsset) {
    setMessage(null);
    setDeletingId(asset.id);
    try {
      const first = await deleteMediaAsset(asset.id);
      if (!first.success) {
        setMessage(first.error);
        return;
      }
      if (first.data && !first.data.deleted) {
        const lines = first.data.usages
          .map((u) => `• ${u.label} (${usageKindLabel(u.kind)})`)
          .join('\n');
        const ok = confirm(
          `This file is still used:\n${lines}\n\nDelete it anyway? Logo/favicon and cover references are cleared automatically; sections using it will lose the image.`,
        );
        if (!ok) return;
        const forced = await deleteMediaAsset(asset.id, { force: true });
        if (!forced.success) {
          setMessage(forced.error);
          return;
        }
      }
      if (websiteId) await load(websiteId, selectedFolder);
    } catch {
      setMessage('Could not delete the file. Please try again.');
    } finally {
      setDeletingId(null);
    }
  }

  const storagePct = storage && storage.limitBytes > 0
    ? Math.min(100, Math.round((storage.usedBytes / storage.limitBytes) * 100))
    : 0;

  return (
    <div className="flex h-full overflow-hidden">
      {/* Folder sidebar */}
      <div className="w-48 shrink-0 border-r border-gray-200 bg-white px-3 py-4">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Folders</p>
          <button
            type="button"
            onClick={() => void handleCreateFolder()}
            className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            aria-label="New folder"
            title="New folder"
          >
            <FolderPlus size={15} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setSelectedFolder(null)}
          className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors ${
            selectedFolder === null ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          <FolderOpen size={15} />
          All files
        </button>
        {folders.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setSelectedFolder(f.id)}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors ${
              selectedFolder === f.id ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            <FolderOpen size={15} />
            {f.name}
          </button>
        ))}
        {storage && (
          <div className="mt-6">
            <p className="mb-1 text-xs text-gray-500">
              {(storage.usedBytes / 1024 / 1024).toFixed(1)} MB of {(storage.limitBytes / 1024 / 1024).toFixed(0)} MB
              ({storage.planName})
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-gray-100">
              <div className="h-full bg-blue-600" style={{ width: `${storagePct}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* Asset grid */}
      <div className="flex flex-1 flex-col overflow-y-auto p-6">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900">Media library</h1>
          <Button size="sm" loading={uploading} onClick={() => fileInputRef.current?.click()}>
            <Upload size={15} />
            Upload
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void uploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {message && (
          <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>
        )}

        {/* Drag-and-drop upload zone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => void handleDrop(e)}
          className={`mb-6 flex h-28 items-center justify-center rounded-lg border-2 border-dashed transition-colors ${
            isDragging ? 'border-blue-400 bg-blue-50' : 'border-gray-300 bg-white'
          }`}
        >
          <p className="text-sm text-gray-500">
            {uploading ? 'Uploading…' : isDragging ? 'Drop files here' : 'Drag & drop files here, or click Upload'}
          </p>
        </div>

        {/* Grid */}
        {assets.length === 0 ? (
          <div className="flex flex-1 items-center justify-center text-gray-400">
            <div className="text-center">
              <p className="text-sm">No media assets yet.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-3 lg:grid-cols-6">
            {assets.map((asset) => {
              const image = isImageAsset(asset);
              const broken = brokenIds.includes(asset.id);
              const filename = asset.fileUrl.split('/').pop() ?? asset.fileType;
              const tileBtn =
                'flex h-7 w-7 items-center justify-center rounded-md bg-white/90 text-gray-600 shadow-sm transition-colors hover:bg-white hover:text-gray-900 disabled:opacity-50';
              return (
                <div key={asset.id} className="overflow-hidden rounded-md border border-gray-200 bg-white shadow-sm">
                  <div className="relative aspect-square bg-gray-100">
                    {image && !broken ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={asset.fileUrl}
                        alt={typeof asset.altText === 'object' && asset.altText !== null
                          ? (asset.altText as Record<string, string>).en ?? ''
                          : filename}
                        className="h-full w-full object-cover"
                        onError={() =>
                          setBrokenIds((prev) => (prev.includes(asset.id) ? prev : [...prev, asset.id]))
                        }
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-1 px-2 text-center text-xs text-gray-400">
                        <ImageOff size={20} />
                        <span>{broken ? 'File missing on server' : asset.fileType}</span>
                      </div>
                    )}
                    <div className="absolute right-1 top-1 flex gap-1">
                      <a
                        href={asset.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Open full size"
                        className={tileBtn}
                      >
                        <Eye size={13} />
                      </a>
                      <button
                        type="button"
                        title="Copy URL"
                        className={tileBtn}
                        onClick={() => void handleCopy(asset)}
                      >
                        {copiedId === asset.id ? <Check size={13} /> : <Link2 size={13} />}
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        disabled={deletingId === asset.id}
                        className={`${tileBtn} hover:!text-rose-600`}
                        onClick={() => void handleDelete(asset)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <p className="truncate px-2 pt-1 text-xs text-gray-600" title={asset.fileUrl}>
                    {filename}
                  </p>
                  <p className="px-2 pb-1.5 text-[11px] text-gray-400">
                    {asset.fileType} · {(asset.size / 1024).toFixed(0)} KB
                    {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
