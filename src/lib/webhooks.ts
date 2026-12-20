import { createHmac } from 'crypto';
import { db } from '@/lib/prisma';

/**
 * Notifies the external site (e.g. to revalidate its cache) after publish/unpublish.
 * Signed with HMAC-SHA256 of the raw body in `X-CMS-Signature: sha256=<hex>`.
 */
export async function dispatchWebhook(
  website: { id: number; tenantId: number; webhookUrl: string | null; webhookSecret: string | null },
  event: string,
  data: Record<string, unknown>,
): Promise<void> {
  if (!website.webhookUrl) return;
  const body = JSON.stringify({ event, websiteId: website.id, timestamp: new Date().toISOString(), ...data });
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-CMS-Event': event };
  if (website.webhookSecret) {
    headers['X-CMS-Signature'] = `sha256=${createHmac('sha256', website.webhookSecret).update(body).digest('hex')}`;
  }
  let statusCode: number | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(website.webhookUrl, { method: 'POST', headers, body, signal: AbortSignal.timeout(5000) });
    statusCode = res.status;
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  await db.webhookDelivery
    .create({ data: { websiteId: website.id, tenantId: website.tenantId, event, url: website.webhookUrl, statusCode, error } })
    .catch(() => undefined);
}
