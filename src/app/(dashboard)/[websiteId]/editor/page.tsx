import { listPages } from '@/actions/pages';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { notFound, redirect } from 'next/navigation';

interface EditorIndexPageProps {
  params: Promise<{ websiteId: string }>;
}

export default async function EditorIndexPage({ params }: EditorIndexPageProps) {
  const { websiteId: rawWebsiteId } = await params;
  const websiteId = parsePositiveSafeInteger(rawWebsiteId);
  if (!websiteId) notFound();

  const result = await listPages(websiteId);
  if (!result.success) notFound();

  const page = result.data.find((item) => item.isHome) ?? result.data[0];
  if (!page) redirect(`/${websiteId}/pages`);

  redirect(`/${websiteId}/editor/${page.id}`);
}
