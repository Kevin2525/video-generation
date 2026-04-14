import { redirect } from 'next/navigation';

export default async function EpisodeStudioIndexPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/episodes/${id}/studio/script`);
}
