import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { tr } from '@/lib/i18n';
import { sendMail, appUrl } from '@/lib/mailer';
import { rateLimit } from '@/lib/rate-limit';
import { randomToken } from '@/lib/tokens';

export interface FormField {
  id: string;
  label: Record<string, string> | string;
  type: 'text' | 'email' | 'phone' | 'number' | 'textarea' | 'select' | 'checkbox' | 'radio' | 'date' | 'file';
  required?: boolean;
  placeholder?: Record<string, string> | string;
  options?: { value: string; label: Record<string, string> | string }[];
}

export const HONEYPOT_FIELD = '_hp';
export const MAX_FORM_FILE_BYTES = 5 * 1024 * 1024; // F11.1
export const FORM_UPLOAD_DIR = path.join(process.cwd(), 'storage', 'form-uploads');

export class SubmitError extends Error {
  constructor(public status: number, message: string, public fieldErrors?: Record<string, string>) {
    super(message);
  }
}

async function verifyCaptcha(token: string | undefined, ip: string | undefined): Promise<boolean> {
  const secret = process.env.CAPTCHA_SECRET;
  if (!secret) return true; // not configured: honeypot + rate limit still apply
  if (!token) return false;
  // Cloudflare Turnstile (hCaptcha uses the same request shape at https://api.hcaptcha.com/siteverify).
  const url = process.env.CAPTCHA_VERIFY_URL ?? 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
  const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
  try {
    const res = await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    return ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+()\d\s.-]{5,25}$/;

/** Validates and stores a visitor submission (F11.4–F11.6). */
export async function submitForm(opts: {
  formId: number;
  values: Record<string, unknown>;
  files: Record<string, File>;
  ip?: string;
  language?: string;
  pageId?: number;
  captchaToken?: string;
}) {
  const form = await db.form.findUnique({ where: { id: opts.formId }, include: { website: { include: { tenant: true } } } });
  if (!form || form.website.status === 'ARCHIVED' || form.website.tenant.status === 'SUSPENDED') {
    throw new SubmitError(404, 'Form not found.');
  }
  const site = form.website;
  const languages = (site.languages as string[]) ?? [site.defaultLanguage];
  const lang = opts.language && languages.includes(opts.language) ? opts.language : site.defaultLanguage;

  // F11.5 spam protection
  const honeypotFilled = typeof opts.values[HONEYPOT_FIELD] === 'string' && (opts.values[HONEYPOT_FIELD] as string).length > 0;
  if (!rateLimit(`form:${form.id}:${opts.ip ?? 'unknown'}`, 5, 60_000) || !rateLimit(`form-ip:${opts.ip ?? 'unknown'}`, 20, 60 * 60_000)) {
    throw new SubmitError(429, 'Too many submissions. Please try again later.');
  }
  if (form.captchaEnabled && !(await verifyCaptcha(opts.captchaToken, opts.ip))) {
    throw new SubmitError(400, 'CAPTCHA verification failed.');
  }

  const fields = (form.fields as unknown as FormField[]) ?? [];
  const clean: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  for (const f of fields) {
    const label = tr(f.label, lang, site.defaultLanguage) || f.id;
    if (f.type === 'file') {
      const file = opts.files[f.id];
      if (!file || file.size === 0) {
        if (f.required) errors[f.id] = `${label} is required.`;
        continue;
      }
      if (file.size > MAX_FORM_FILE_BYTES) { errors[f.id] = `${label} must be 5 MB or smaller.`; continue; }
      const safeName = file.name.replace(/[^\w.-]+/g, '_').slice(-100);
      const stored = `${randomToken(12)}-${safeName}`;
      await mkdir(path.join(FORM_UPLOAD_DIR, String(form.id)), { recursive: true });
      await writeFile(path.join(FORM_UPLOAD_DIR, String(form.id), stored), Buffer.from(await file.arrayBuffer()));
      clean[f.id] = { file: stored, name: file.name, size: file.size, type: file.type };
      continue;
    }
    const raw = opts.values[f.id];
    const value = f.type === 'checkbox'
      ? (Array.isArray(raw) ? raw.map(String) : raw == null || raw === '' ? [] : [String(raw)])
      : raw == null ? '' : String(raw).trim().slice(0, 10_000);
    const empty = Array.isArray(value) ? value.length === 0 : value === '';
    if (empty) {
      if (f.required) errors[f.id] = `${label} is required.`;
      continue;
    }
    const str = Array.isArray(value) ? '' : value;
    if (f.type === 'email' && !EMAIL_RE.test(str)) errors[f.id] = `${label} must be a valid email.`;
    else if (f.type === 'phone' && !PHONE_RE.test(str)) errors[f.id] = `${label} must be a valid phone number.`;
    else if (f.type === 'number' && Number.isNaN(Number(str))) errors[f.id] = `${label} must be a number.`;
    else if (f.type === 'date' && Number.isNaN(Date.parse(str))) errors[f.id] = `${label} must be a date.`;
    else if ((f.type === 'select' || f.type === 'radio' || f.type === 'checkbox') && f.options?.length) {
      const allowed = f.options.map((o) => o.value);
      const vals = Array.isArray(value) ? value : [value];
      if (!vals.every((v) => allowed.includes(v))) errors[f.id] = `${label} has an invalid option.`;
    }
    clean[f.id] = f.type === 'number' ? Number(str) : value;
  }
  if (Object.keys(errors).length) throw new SubmitError(422, 'Please correct the highlighted fields.', errors);

  const submission = await db.formSubmission.create({
    data: {
      formId: form.id,
      tenantId: form.tenantId,
      values: clean as Prisma.InputJsonValue,
      language: lang,
      pageId: opts.pageId && (await db.page.findFirst({ where: { id: opts.pageId, websiteId: site.id }, select: { id: true } })) ? opts.pageId : null,
      ip: opts.ip ?? null,
      spamScore: honeypotFilled ? 1 : 0,
    },
  });

  // Honeypot hits are stored (flagged) but never emailed; the bot still sees "success".
  if (!honeypotFilled) {
    const notify = ((form.notifyEmails as string[]) ?? []).filter((e) => EMAIL_RE.test(e));
    if (notify.length) {
      const lines = fields
        .filter((f) => clean[f.id] !== undefined)
        .map((f) => {
          const v = clean[f.id];
          const shown = v && typeof v === 'object' && 'name' in (v as object) ? `[file] ${(v as { name: string }).name}` : Array.isArray(v) ? v.join(', ') : String(v);
          return `${tr(f.label, site.defaultLanguage, site.defaultLanguage) || f.id}: ${shown}`;
        });
      const replyTo = fields.filter((f) => f.type === 'email').map((f) => clean[f.id]).find((v): v is string => typeof v === 'string');
      sendMail({
        to: notify,
        subject: `New submission: ${form.name} (${site.name})`,
        text: `${lines.join('\n')}\n\nView inbox: ${appUrl(`/${site.id}/forms/${form.id}/submissions`)}`,
        replyTo,
      }).catch((e) => console.error('[forms] notification failed', e));
    }
  }

  let redirectPath: number | null = null;
  if (form.redirectPageId) redirectPath = form.redirectPageId; // resolved to a path by the API route
  return { submissionId: submission.id, message: tr(form.successMessage, lang, site.defaultLanguage), redirectPageId: redirectPath, website: site };
}
