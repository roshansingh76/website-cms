import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { ApiError, apiHandler, pagePath, preflight } from '@/lib/headless';
import { getLiveSnapshot } from '@/lib/snapshot';
import { HONEYPOT_FIELD, SubmitError, submitForm, type FormField } from '@/lib/form-submit';
import { tr } from '@/lib/i18n';
import { parsePositiveSafeInteger } from '@/lib/ids';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/** GET /api/v1/forms/:formId?lang=xx — form definition for rendering (requires API key). */
export const GET = apiHandler<{ formId: string }>(async (ctx, { formId }) => {
  const id = parsePositiveSafeInteger(formId);
  if (!id) throw new ApiError(400, 'invalid_id', 'Invalid form ID.');
  const s = ctx.snapshot;
  const form = s.forms.find((f) => f.id === id);
  if (!form) throw new ApiError(404, 'not_found', 'Form not found.');
  const d = s.website.defaultLanguage;
  return {
    id: form.id,
    name: form.name,
    captchaEnabled: form.captchaEnabled,
    captchaSiteKey: form.captchaEnabled ? process.env.CAPTCHA_SITE_KEY ?? null : null,
    honeypotField: HONEYPOT_FIELD,
    submitUrl: `/api/v1/forms/${form.id}`,
    fields: ((form.fields as FormField[]) ?? []).map((f) => ({
      id: f.id,
      type: f.type,
      required: !!f.required,
      label: tr(f.label, ctx.lang, d),
      placeholder: tr(f.placeholder, ctx.lang, d),
      options: f.options?.map((o) => ({ value: o.value, label: tr(o.label, ctx.lang, d) })),
    })),
  };
});

function originAllowed(origin: string | null, siteUrl: string | null, extra: string[]): boolean {
  if (!origin) return true; // server-to-server
  const allowed = [...extra];
  try { if (siteUrl) allowed.push(new URL(siteUrl).origin); } catch { /* ignore */ }
  return allowed.includes(origin);
}

/**
 * POST /api/v1/forms/:formId — public visitor submission. No API key needed so static sites
 * can post directly from the browser; CORS is restricted to the website's Site URL and the
 * allowed origins of its API keys. Accepts JSON or multipart/form-data (for file fields).
 * Optional fields: `_hp` (honeypot), `_lang`, `_pageId`, `_captcha`.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ formId: string }> }) {
  const { formId: rawFormId } = await params;
  const formId = parsePositiveSafeInteger(rawFormId);
  if (!formId) return NextResponse.json({ error: { code: 'invalid_id', message: 'Invalid form ID.' } }, { status: 400 });
  const origin = req.headers.get('origin');
  const form = await db.form.findUnique({ where: { id: formId }, include: { website: { include: { apiKeys: { where: { revokedAt: null } } } } } });
  const extraOrigins = form?.website.apiKeys.flatMap((k) => (k.allowedOrigins as string[]) ?? []) ?? [];
  const cors: Record<string, string> =
    form && origin && originAllowed(origin, form.website.siteUrl, extraOrigins)
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
      : {};
  if (!form) return NextResponse.json({ error: { code: 'not_found', message: 'Form not found.' } }, { status: 404 });
  if (!originAllowed(origin, form.website.siteUrl, extraOrigins)) {
    return NextResponse.json({ error: { code: 'origin_not_allowed', message: 'Origin not allowed.' } }, { status: 403 });
  }

  const values: Record<string, unknown> = {};
  const files: Record<string, File> = {};
  try {
    const type = req.headers.get('content-type') ?? '';
    if (type.includes('multipart/form-data') || type.includes('application/x-www-form-urlencoded')) {
      const fd = await req.formData();
      for (const key of new Set(fd.keys())) {
        const all = fd.getAll(key);
        const first = all[0];
        if (first instanceof File) files[key] = first;
        else values[key] = all.length > 1 ? all.map(String) : String(first);
      }
    } else {
      Object.assign(values, (await req.json()) as Record<string, unknown>);
    }
  } catch {
    return NextResponse.json({ error: { code: 'bad_request', message: 'Invalid request body.' } }, { status: 400, headers: cors });
  }

  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip') ?? undefined;
    const result = await submitForm({
      formId, values, files, ip,
      language: typeof values._lang === 'string' ? values._lang : undefined,
      pageId: typeof values._pageId === 'string'
        ? parsePositiveSafeInteger(values._pageId) ?? undefined
        : undefined,
      captchaToken: typeof values._captcha === 'string' ? values._captcha : undefined,
    });
    let redirectTo: string | null = null;
    if (result.redirectPageId) {
      const live = await getLiveSnapshot(result.website.id);
      const page = live?.snapshot.pages.find((p) => p.id === result.redirectPageId);
      if (live && page) redirectTo = pagePath(live.snapshot, page, typeof values._lang === 'string' ? values._lang : live.snapshot.website.defaultLanguage);
    }
    return NextResponse.json({ success: true, message: result.message, redirectTo }, { headers: cors });
  } catch (e) {
    if (e instanceof SubmitError) {
      return NextResponse.json({ success: false, error: { code: 'invalid', message: e.message, fields: e.fieldErrors } }, { status: e.status, headers: cors });
    }
    console.error('[forms] submit failed', e);
    return NextResponse.json({ success: false, error: { code: 'server_error', message: 'Could not submit form.' } }, { status: 500, headers: cors });
  }
}
