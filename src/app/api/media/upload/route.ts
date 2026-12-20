import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { requireWebsiteAccess, ActionError } from '@/lib/guards';
import { saveMediaFile, StorageError } from '@/lib/storage';
import { checkStorageLimit } from '@/lib/plan-limits';
import { logAudit } from '@/lib/audit';
import { parsePositiveSafeInteger } from '@/lib/ids';

/**
 * POST /api/media/upload (multipart: file, websiteId, folderId?)
 * Server Actions have a 1 MB body limit, so uploads go through this route
 * handler (see src/actions/media.ts). Files are validated by magic bytes and
 * raster images get resized WebP variants in src/lib/storage.ts (F8.1/F8.3).
 */
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Expected a multipart form upload.' }, { status: 400 });
  }
  const file = form.get('file');
  const websiteId = parsePositiveSafeInteger(form.get('websiteId'));
  const folderRaw = form.get('folderId');
  const folderId = folderRaw ? parsePositiveSafeInteger(folderRaw) : null;
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided.' }, { status: 400 });
  if (!websiteId) return NextResponse.json({ error: 'Invalid websiteId.' }, { status: 400 });

  try {
    const { user, website } = await requireWebsiteAccess(websiteId, 'media', 'EDIT');
    if (folderId) {
      const folder = await db.mediaFolder.findFirst({ where: { id: folderId, websiteId }, select: { id: true } });
      if (!folder) return NextResponse.json({ error: 'Folder not found.' }, { status: 400 });
    }
    const buf = Buffer.from(await file.arrayBuffer());
    // Storage limit is checked against the declared size before writing anything (F2.4/F8.5).
    await checkStorageLimit(website.tenantId, buf.length).catch((e: Error) => {
      throw new ActionError(e.message);
    });
    const stored = await saveMediaFile(websiteId, buf);
    const asset = await db.mediaAsset.create({
      data: {
        websiteId,
        tenantId: website.tenantId,
        folderId,
        fileUrl: stored.fileUrl,
        fileType: stored.fileType,
        size: stored.size,
        width: stored.width,
        height: stored.height,
        altText: {} as Prisma.InputJsonValue,
        variants: (stored.variants ?? undefined) as Prisma.InputJsonValue,
        createdBy: user.id,
      },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPLOAD_MEDIA_ASSET', entityType: 'MediaAsset', entityId: asset.id,
      after: { fileUrl: stored.fileUrl, size: stored.size, fileType: stored.fileType },
    });
    return NextResponse.json({ success: true, asset });
  } catch (e) {
    if (e instanceof ActionError) return NextResponse.json({ error: e.message }, { status: 403 });
    if (e instanceof StorageError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof Error && /limit reached/i.test(e.message)) return NextResponse.json({ error: e.message }, { status: 403 });
    console.error('[media/upload]', e);
    return NextResponse.json({ error: 'Upload failed. Please try again.' }, { status: 500 });
  }
}
