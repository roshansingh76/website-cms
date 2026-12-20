import { notFound, redirect } from 'next/navigation';
import { parsePositiveSafeInteger } from '@/lib/ids';

// REDESIGN v3.1: /[websiteId] itself had no page in the original app, so
// visiting a bare website root 404'd. Send it to the website overview
// (access is still validated by the pass-through [websiteId] layout).
interface WebsiteIndexPageProps {
  params: Promise<{ websiteId: string }>;
}

export default async function WebsiteIndexPage({ params }: WebsiteIndexPageProps) {
  const { websiteId: rawWebsiteId } = await params;
  const websiteId = parsePositiveSafeInteger(rawWebsiteId);
  if (!websiteId) notFound();

  redirect(`/${websiteId}/overview`);
}
