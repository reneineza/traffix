import { getUserOrganisations } from "@/lib/auth/guards.js";
import { TEMPLATES } from "@/lib/data/templates.js";
import { NewProjectForm } from "./new-project-form.js";
import { PageHeader } from "@/components/ui/index.js";

export const metadata = { title: "New project" };

export default async function NewProjectPage() {
  const organisations = await getUserOrganisations();

  // Only organisations the user administers can hold a new project. An
  // ordinary member of an organisation has no authority to create one there.
  const eligible = organisations.filter((o) => o.orgRole === "org_admin");

  // Templates are passed as plain data: the form is a Client Component and
  // cannot import the server-side template module.
  const templates = TEMPLATES.map((t) => ({
    key: t.key,
    label: t.label,
    category: t.category,
    summary: t.summary,
    studyType: t.project.study_type,
    suggestedName: t.project.name ?? null,
    suggestedCode: t.project.code ?? null,
    suggestedClient: t.project.client_name ?? null,
    suggestedStudyArea: t.project.study_area_name ?? null,
    creates: t.creates ?? [],
    excludes: t.excludes ?? [],
  }));

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="New project"
        description="Start from a template to get a configured study, or create a blank project and set it up yourself."
      />
      <NewProjectForm organisations={eligible} templates={templates} />
    </div>
  );
}
