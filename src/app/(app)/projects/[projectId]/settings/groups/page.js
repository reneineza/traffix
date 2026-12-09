import { requireProject } from "@/lib/auth/guards.js";
import { getProjectMembers, getSurveyGroups } from "@/lib/data/queries.js";
import { PageHeader } from "@/components/ui/index.js";
import { GroupsManager } from "./groups-manager.js";

export const metadata = { title: "Survey groups" };

export default async function GroupsPage({ params }) {
  const { projectId } = await params;
  await requireProject(projectId, "project.groups.manage");

  const [groups, members] = await Promise.all([
    getSurveyGroups(projectId),
    getProjectMembers(projectId),
  ]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Survey groups"
        description="The field teams that fieldwork tasks are assigned to. Planned size comes from the study plan and is compared against actual membership, so a short-staffed team is visible before fieldwork rather than after."
      />
      <GroupsManager projectId={projectId} groups={groups} members={members} />
    </div>
  );
}
