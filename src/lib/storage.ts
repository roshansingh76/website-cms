import { mkdir, unlink, writeFile } from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { randomToken } from '@/lib/tokens';
import type { FileType } from '@/generated/prisma';

/** Media library storage (F8.1, F8.3). Files live under public/uploads/<websiteId>/. */
export const UPLOAD_ROOT = path.join(process.cwd(), 'public', 'uploads');
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
export const VARIANT_WIDTHS = [320, 640, 1024, 1600] as const;

export type MediaKind = 'jpg' | 'png' | 'webp' | 'gif' | 'svg' | 'pdf';

export interface DetectedFile {
  kind: MediaKind;
  ext: string;
  mime: string;
  fileType: FileType;
}

export class StorageError extends Error {}

const startsWith = (buf: Buffer, bytes: number[], offset = 0) =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

/** Identifies the file by its magic bytes (SVG by text sniffing). Returns null for unsupported files. */
export function detectFile(buf: Buffer): DetectedFile | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return { kind: 'jpg', ext: 'jpg', mime: 'image/jpeg', fileType: 'IMAGE' };
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'png', ext: 'png', mime: 'image/png', fileType: 'IMAGE' };
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { kind: 'webp', ext: 'webp', mime: 'image/webp', fileType: 'IMAGE' };
  }
  if (startsWith(buf, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || startsWith(buf, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) {
    return { kind: 'gif', ext: 'gif', mime: 'image/gif', fileType: 'IMAGE' };
  }
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { kind: 'pdf', ext: 'pdf', mime: 'application/pdf', fileType: 'PDF' };
  // SVG: UTF-8 text whose first element (after optional BOM, XML declaration, comments, doctype) is <svg.
  const head = buf.subarray(0, 4096).toString('utf8').replace(/^﻿/, '');
  if (!head.includes('\u0000')) {
    const stripped = head
      .replace(/^\s*<\?xml[\s\S]*?\?>/i, '')
      .replace(/^(\s*<!--[\s\S]*?-->)*/g, '')
      .replace(/^\s*<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/i, '')
      .replace(/^(\s*<!--[\s\S]*?-->)*/g, '');
    if (/^\s*<svg[\s>]/i.test(stripped)) return { kind: 'svg', ext: 'svg', mime: 'image/svg+xml', fileType: 'SVG' };
  }
  return null;
}

/** Rejects SVGs with active content. Returns an error message or null if the SVG is acceptable. */
export function svgProblem(buf: Buffer): string | null {
  const text = buf.toString('utf8');
  if (/<script/i.test(text)) return 'SVG files may not contain scripts.';
  if (/[\s"'/;]on[a-z]+\s*=/i.test(text)) return 'SVG files may not contain event handler attributes.';
  if (/javascript\s*:/i.test(text) || /&#(x0*6a|0*106);?/i.test(text)) return 'SVG files may not contain javascript: links.';
  if (/<!ENTITY/i.test(text)) return 'SVG files may not declare XML entities.';
  if (/<foreignObject/i.test(text)) return 'SVG files may not contain foreignObject elements.';
  return null;
}

export interface StoredFile {
  fileUrl: string;
  fileType: FileType;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  variants: Record<string, string> | null;
}

function websiteDir(websiteId: number): string {
  if (!Number.isSafeInteger(websiteId) || websiteId <= 0) throw new StorageError('Invalid website id.');
  return path.join(UPLOAD_ROOT, String(websiteId));
}

/** Validates and saves an uploaded media file, generating responsive WebP variants for raster images. */
export async function saveMediaFile(websiteId: number, buf: Buffer): Promise<StoredFile> {
  if (buf.length === 0) throw new StorageError('The file is empty.');
  if (buf.length > MAX_MEDIA_BYTES) throw new StorageError('Files must be 10 MB or smaller.');
  const detected = detectFile(buf);
  if (!detected) throw new StorageError('Unsupported file type. Allowed: JPG, PNG, WebP, SVG, GIF, PDF.');
  if (detected.kind === 'svg') {
    const problem = svgProblem(buf);
    if (problem) throw new StorageError(problem);
  }

  const dir = websiteDir(websiteId);
  await mkdir(dir, { recursive: true });
  const base = randomToken(12);
  const urlBase = `/uploads/${websiteId}/${base}`;
  const written: string[] = [];
  const write = async (name: string, data: Buffer) => {
    const p = path.join(dir, name);
    await writeFile(p, data);
    written.push(p);
  };

  try {
    if (detected.kind === 'jpg' || detected.kind === 'png' || detected.kind === 'webp') {
      let meta: sharp.Metadata;
      try {
        meta = await sharp(buf).metadata();
      } catch {
        throw new StorageError('The image could not be read.');
      }
      let original = buf;
      let width = meta.width ?? null;
      let height = meta.height ?? null;
      if (meta.orientation && meta.orientation > 1) {
        const { data, info } = await sharp(buf).rotate().toBuffer({ resolveWithObject: true });
        original = data;
        width = info.width;
        height = info.height;
      }
      await write(`${base}.${detected.ext}`, original);
      const variants: Record<string, string> = {};
      for (const w of VARIANT_WIDTHS) {
        if (width && w > width) continue;
        await write(`${base}-${w}.webp`, await sharp(original).resize({ width: w }).webp({ quality: 80 }).toBuffer());
        variants[String(w)] = `${urlBase}-${w}.webp`;
      }
      await write(`${base}.full.webp`, await sharp(original).webp({ quality: 82 }).toBuffer());
      variants.full = `${urlBase}.full.webp`;
      return { fileUrl: `${urlBase}.${detected.ext}`, fileType: 'IMAGE', mime: detected.mime, size: original.length, width, height, variants };
    }

    let width: number | null = null;
    let height: number | null = null;
    if (detected.kind === 'gif' || detected.kind === 'svg') {
      try {
        const meta = await sharp(buf).metadata();
        width = meta.width ?? null;
        height = meta.pageHeight ?? meta.height ?? null;
      } catch {
        if (detected.kind === 'gif') throw new StorageError('The image could not be read.');
      }
    }
    await write(`${base}.${detected.ext}`, buf);
    return { fileUrl: `${urlBase}.${detected.ext}`, fileType: detected.fileType, mime: detected.mime, size: buf.length, width, height, variants: null };
  } catch (e) {
    await Promise.all(written.map((p) => unlink(p).catch(() => undefined)));
    throw e;
  }
}

/** Maps a root-relative /uploads/... URL to a file path, refusing anything outside UPLOAD_ROOT. */
function uploadPath(url: string): string | null {
  if (!url.startsWith('/uploads/')) return null;
  const p = path.resolve(UPLOAD_ROOT, '.' + url.slice('/uploads'.length));
  return p.startsWith(UPLOAD_ROOT + path.sep) ? p : null;
}

/** Deletes an asset's original and all variants from disk. Missing files are ignored. */
export async function deleteMediaFiles(fileUrl: string, variants: unknown): Promise<void> {
  const urls = [fileUrl];
  if (variants && typeof variants === 'object' && !Array.isArray(variants)) {
    for (const v of Object.values(variants as Record<string, unknown>)) if (typeof v === 'string') urls.push(v);
  }
  await Promise.all(
    urls.map((u) => {
      const p = uploadPath(u);
      return p ? unlink(p).catch(() => undefined) : undefined;
    }),
  );
}

/** Display name for an asset (there is no original filename column yet). */
export function fileNameFromUrl(fileUrl: string): string {
  return fileUrl.split('/').pop() ?? fileUrl;
}
