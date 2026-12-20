import { notFound, redirect } from 'next/navigation';
import { parsePositiveSafeInteger } from '@/lib/ids';

interface LegacyEditorPageProps {
  params: Promise<{ websiteId: string }>;
}

export default async function LegacyEditorPage({ params }: LegacyEditorPageProps) {
  const { websiteId: rawWebsiteId } = await params;
  const websiteId = parsePositiveSafeInteger(rawWebsiteId);
  if (!websiteId) notFound();

  redirect(`/${websiteId}/editor`);
}
