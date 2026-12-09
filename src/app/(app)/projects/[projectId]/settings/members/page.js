import { requireProject } from "@/lib/auth/guards.js";
import {
  getPendingInvitations,
  getProjectMembers,
  getSurveyGroups,
} from "@/lib/data/queries.js";
import { PageHeader } from "@/components/ui/index.js";
import { MembersManager } from "./members-manager.js";

export const metadata = { title: "Members" };

export default async function MembersPage({ params }) {
  const { projectId } = await params;
  const ctx = await requireProject(projectId, "project.members.manage");

  const [members, groups, invitations] = await Promise.all([
    getProjectMembers(projectId),
    getSurveyGroups(projectId),
    getPendingInvitations(projectId),
  ]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Members and invitations"
        description="Invite people to the project and set what each may do. Invitations are matched by email address when the person creates an account."
      />

      <MembersManager
        projectId={projectId}
        members={members}
        groups={groups}
        invitations={invitations}
        currentUserId={ctx.user.id}
      />
    </div>
  );
}
