import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { requireWebsiteAccess, ActionError } from '@/lib/guards';
import { submitForm, SubmitError } from '@/lib/form-submit';
import { parsePositiveSafeInteger } from '@/lib/ids';

/**
 * POST /api/preview/form?websiteId=&token=&lang=&formId=&pageId=
 *
 * v5.0: backs the contact FORM rendered by GET /api/preview. Submissions go
 * through the exact same pipeline as the public headless endpoint
 * (validation, honeypot, rate limits, file storage, Forms inbox, email
 * notification) via `submitForm`, then redirect back to the preview page
 * with ?formSent=1 / ?formError=... so the visitor sees the outcome.
 *
 * Access mirrors GET /api/preview: a valid preview token for this website,
 * or a signed-in user with VIEW access to its pages (editor preview).
 * The form must belong to the website in the query string.
 */
export const dynamic = 'force-dynamic';

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function POST(req: NextRequest) {
  const websiteId = parsePositiveSafeInteger(req.nextUrl.searchParams.get('websiteId'));
  const formId = parsePositiveSafeInteger(req.nextUrl.searchParams.get('formId'));
  const token = req.nextUrl.searchParams.get('token');
  const lang = req.nextUrl.searchParams.get('lang') ?? undefined;
  const pageId = parsePositiveSafeInteger(req.nextUrl.searchParams.get('pageId')) ?? undefined;
  if (!websiteId || !formId) {
    return new NextResponse('Missing websiteId/formId.', { status: 400 });
  }

  // Redirect target: same-origin Referer (the preview page the visitor was
  // on) with outcome params, else a fresh preview URL for this website.
  const back = (outcome: string): NextResponse => {
    const referer = req.headers.get('referer');
    let url: URL | null = null;
    try {
      const candidate = referer ? new URL(referer) : null;
      if (candidate && candidate.origin === req.nextUrl.origin && candidate.pathname.endsWith('/api/preview')) {
        url = candidate;
      }
    } catch { /* fall through */ }
    if (!url) {
      url = new URL('/api/preview', req.nextUrl.origin);
      url.searchParams.set('websiteId', String(websiteId));
      if (token) url.searchParams.set('token', token);
      if (lang) url.searchParams.set('lang', lang);
      if (pageId) url.searchParams.set('pageId', String(pageId));
    }
    if (outcome.startsWith('formSent')) url.searchParams.set('formSent', '1');
    else url.searchParams.set('formError', outcome.slice('formError='.length));
    return NextResponse.redirect(url, 303);
  };

  try {
    let authorized = false;
    if (token) {
      const link = await db.previewLink.findUnique({ where: { token } });
      if (link && link.websiteId === websiteId && link.expiresAt > new Date()) authorized = true;
    }
    if (!authorized) {
      await requireWebsiteAccess(websiteId, 'pages', 'VIEW');
      authorized = true;
    }
    if (!authorized) throw new ActionError('Not authorized.');

    // The form must belong to this website (never trust the client to pair them).
    const form = await db.form.findUnique({ where: { id: formId }, select: { id: true, websiteId: true } });
    if (!form || form.websiteId !== websiteId) {
      return back('formError=This form is no longer available.');
    }

    const values: Record<string, unknown> = {};
    const files: Record<string, File> = {};
    try {
      const fd = await req.formData();
      for (const key of new Set(fd.keys())) {
        const all = fd.getAll(key);
        const first = all[0];
        if (first instanceof File) files[key] = first;
        else values[key] = all.length > 1 ? all.map(String) : String(first);
      }
    } catch {
      return back('formError=Could not read the form submission.');
    }

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip') ?? undefined;
    await submitForm({
      formId,
      values,
      files,
      ip,
      language: typeof values._lang === 'string' ? values._lang : lang,
      pageId,
    });
    return back('formSent=1');
  } catch (e) {
    if (e instanceof SubmitError) {
      return back(`formError=${encodeURIComponent(e.message.slice(0, 180))}`);
    }
    if (e instanceof ActionError) {
      return new NextResponse(esc(e.message), { status: 403 });
    }
    console.error('[preview-form]', e);
    return back('formError=Could not submit the form. Please try again.');
  }
}
