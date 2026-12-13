import { createFileRoute } from '@tanstack/react-router';
import { LocalQrPage } from '@/features/local-qr';
import { loadJoinData } from '@/lib/join-data';
export const Route = createFileRoute('/qr/$code')({
  loader: ({ params }) => loadJoinData({ data: params.code }),
  component: Page,
});
function Page() {
  const { code } = Route.useParams();
  const { program } = Route.useLoaderData();
  return <LocalQrPage code={code} initialProgram={program ?? undefined} />;
}
