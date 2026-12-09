import { requireProject } from "@/lib/auth/guards.js";
import { PageHeader } from "@/components/ui/index.js";
import { NewRouteForm } from "./new-route-form.js";

export const metadata = { title: "New route" };

export default async function NewRoutePage({ params }) {
  const { projectId } = await params;
  await requireProject(projectId, "network.edit");

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="New route"
        description="A route is the logical service. Its physical path is held separately as one or more alignments, which is what lets a baseline and an alternative be compared."
      />
      <NewRouteForm projectId={projectId} />
    </div>
  );
}
