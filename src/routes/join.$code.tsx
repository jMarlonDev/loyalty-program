import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { EnrollmentPage } from '@/features/enrollment';
import { loadJoinData } from '@/lib/join-data';
export const Route = createFileRoute('/join/$code')({
  loader: ({ params }) => loadJoinData({ data: params.code }),
  component: Page,
});
function Page() {
  const { code } = Route.useParams();
  const { program, hasSession } = Route.useLoaderData();
  const navigate = useNavigate();
  return (
    <EnrollmentPage
      code={code}
      initialProgram={program ?? undefined}
      hasSession={hasSession}
      onCard={(cardId) =>
        void navigate({ href: `/cards?card=${encodeURIComponent(cardId)}` })
      }
    />
  );
}
