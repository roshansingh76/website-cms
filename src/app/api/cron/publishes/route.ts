import { NextRequest, NextResponse } from 'next/server';

/**
 * GET/POST /api/cron/publishes — runs due scheduled publishes (F14.3).
 * Point your platform's cron (Vercel Cron, GitHub Actions, server cron) at this
 * every minute. Set CRON_SECRET in the environment and send it as
 * `Authorization: Bearer <secret>`; when CRON_SECRET is unset the endpoint
 * still runs (only already-due jobs execute) but logs a warning.
 */
export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}

async function handle(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    if (req.headers.get('authorization') !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
  } else {
    console.warn('[cron/publishes] CRON_SECRET is not set — endpoint is unauthenticated. Set CRON_SECRET in production.');
  }
  const { runDueScheduledPublishes } = await import('@/actions/publishing');
  const result = await runDueScheduledPublishes();
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }
  return NextResponse.json({ success: true, ...result.data });
}
