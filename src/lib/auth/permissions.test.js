import { describe as group, expect, it } from "vitest";
import {
  CAPABILITIES,
  PROJECT_ROLES,
  can,
  capabilitiesFor,
  denialReason,
  effectiveProjectRole,
  isRestrictedToOwnTasks,
  navigationFor,
  roleCan,
  sortRoles,
} from "./permissions.js";

group("effectiveProjectRole", () => {
  it("returns the explicit project role for an ordinary member", () => {
    expect(effectiveProjectRole({ projectRole: "surveyor" })).toBe("surveyor");
  });

  it("elevates an organisation administrator to project manager", () => {
    // Mirrors public.project_role_of(): org admins inherit full project
    // capability without an explicit membership row.
    expect(effectiveProjectRole({ orgRole: "org_admin" })).toBe("project_manager");
    expect(
      effectiveProjectRole({ orgRole: "org_admin", projectRole: "viewer" })
    ).toBe("project_manager");
  });

  it("elevates a platform administrator to project manager", () => {
    expect(effectiveProjectRole({ platformRole: "platform_admin" })).toBe(
      "project_manager"
    );
  });

  it("returns null for someone with no role at all", () => {
    expect(effectiveProjectRole({})).toBeNull();
    expect(effectiveProjectRole()).toBeNull();
  });
});

group("roleCan", () => {
  it("denies every capability to a null role", () => {
    for (const capability of Object.keys(CAPABILITIES)) {
      expect(roleCan(null, capability)).toBe(false);
    }
  });

  it("denies an unknown capability rather than permitting it", () => {
    // A typo in a capability name must fail closed.
    expect(roleCan("project_manager", "does.not.exist")).toBe(false);
  });

  it("grants a project manager every capability", () => {
    for (const capability of Object.keys(CAPABILITIES)) {
      expect(roleCan("project_manager", capability)).toBe(true);
    }
  });

  it("lets an engineer edit the network but not manage members", () => {
    expect(roleCan("engineer", "network.edit")).toBe(true);
    expect(roleCan("engineer", "survey.design")).toBe(true);
    expect(roleCan("engineer", "project.members.manage")).toBe(false);
    expect(roleCan("engineer", "survey.assign")).toBe(false);
  });

  it("lets an analyst analyse but not change the network or survey design", () => {
    expect(roleCan("analyst", "analysis.run")).toBe(true);
    expect(roleCan("analyst", "report.create")).toBe(true);
    expect(roleCan("analyst", "scenario.edit")).toBe(true);
    expect(roleCan("analyst", "network.edit")).toBe(false);
    expect(roleCan("analyst", "survey.design")).toBe(false);
  });

  it("restricts a surveyor to collecting data", () => {
    expect(roleCan("surveyor", "fieldwork.collect")).toBe(true);
    expect(roleCan("surveyor", "fieldwork.viewOwn")).toBe(true);
    expect(roleCan("surveyor", "network.view")).toBe(true);

    // A surveyor must not see the whole project dataset, review submissions,
    // or run analyses.
    expect(roleCan("surveyor", "fieldwork.viewAll")).toBe(false);
    expect(roleCan("surveyor", "data.review")).toBe(false);
    expect(roleCan("surveyor", "data.correct")).toBe(false);
    expect(roleCan("surveyor", "analysis.run")).toBe(false);
    expect(roleCan("surveyor", "report.create")).toBe(false);
  });

  it("gives a viewer read access and nothing more", () => {
    expect(roleCan("viewer", "network.view")).toBe(true);
    expect(roleCan("viewer", "analysis.view")).toBe(true);
    expect(roleCan("viewer", "report.view")).toBe(true);
    expect(roleCan("viewer", "data.export")).toBe(true);

    expect(roleCan("viewer", "fieldwork.collect")).toBe(false);
    expect(roleCan("viewer", "network.edit")).toBe(false);
    expect(roleCan("viewer", "analysis.run")).toBe(false);
    expect(roleCan("viewer", "report.create")).toBe(false);
    expect(roleCan("viewer", "data.review")).toBe(false);
  });

  it("reserves correction of submitted data to project managers alone", () => {
    // Raw field data must not be alterable by the person who collected it.
    const roles = Object.keys(PROJECT_ROLES);
    const allowed = roles.filter((r) => roleCan(r, "data.correct"));
    expect(allowed).toEqual(["project_manager"]);
  });

  it("reserves deletion of observations to project managers alone", () => {
    const roles = Object.keys(PROJECT_ROLES);
    const allowed = roles.filter((r) => roleCan(r, "data.delete"));
    expect(allowed).toEqual(["project_manager"]);
  });
});

group("can — full context", () => {
  it("grants an org admin a manager-only capability", () => {
    expect(can({ orgRole: "org_admin" }, "project.members.manage")).toBe(true);
  });

  it("denies a surveyor a manager-only capability", () => {
    expect(can({ projectRole: "surveyor" }, "data.review")).toBe(false);
  });

  it("denies everything to someone with no membership", () => {
    expect(can({}, "network.view")).toBe(false);
  });
});

group("capability declarations", () => {
  it("names an enforcing database rule for every capability", () => {
    // This guards against adding a client-only permission with no server or
    // database rule behind it.
    for (const [key, cap] of Object.entries(CAPABILITIES)) {
      expect(cap.enforcedBy, `${key} must declare how it is enforced`).toBeTruthy();
      expect(cap.enforcedBy.length).toBeGreaterThan(10);
    }
  });

  it("gives every capability at least one holding role", () => {
    for (const [key, cap] of Object.entries(CAPABILITIES)) {
      expect(cap.roles.length, `${key} must be held by some role`).toBeGreaterThan(0);
    }
  });

  it("uses only declared project roles", () => {
    const valid = new Set(Object.keys(PROJECT_ROLES));
    for (const [key, cap] of Object.entries(CAPABILITIES)) {
      for (const role of cap.roles) {
        expect(valid.has(role), `${key} refers to unknown role ${role}`).toBe(true);
      }
    }
  });
});

group("isRestrictedToOwnTasks", () => {
  it("restricts only the surveyor role", () => {
    expect(isRestrictedToOwnTasks("surveyor")).toBe(true);
    expect(isRestrictedToOwnTasks("project_manager")).toBe(false);
    expect(isRestrictedToOwnTasks("engineer")).toBe(false);
    expect(isRestrictedToOwnTasks("analyst")).toBe(false);
    expect(isRestrictedToOwnTasks("viewer")).toBe(false);
  });
});

group("navigationFor", () => {
  it("shows a project manager the full navigation", () => {
    const nav = navigationFor({ projectRole: "project_manager" }).map((n) => n.key);
    expect(nav).toContain("data");
    expect(nav).toContain("analysis");
    expect(nav).toContain("scenarios");
    expect(nav).toContain("reports");
    expect(nav).toContain("network");
  });

  it("hides data management and analysis from a surveyor", () => {
    const nav = navigationFor({ projectRole: "surveyor" }).map((n) => n.key);
    expect(nav).toContain("fieldwork");
    expect(nav).toContain("network");
    expect(nav).not.toContain("data");
    expect(nav).not.toContain("analysis");
    expect(nav).not.toContain("scenarios");
  });

  it("hides the organisation section from a non-admin", () => {
    const member = navigationFor({ projectRole: "project_manager" }).map((n) => n.key);
    expect(member).not.toContain("organisation");

    const admin = navigationFor({ orgRole: "org_admin" }).map((n) => n.key);
    expect(admin).toContain("organisation");
  });

  it("hides project-scoped items when no project is selected", () => {
    const nav = navigationFor(
      { projectRole: "project_manager" },
      { hasProject: false }
    ).map((n) => n.key);

    expect(nav).toContain("overview");
    expect(nav).toContain("projects");
    expect(nav).not.toContain("network");
    expect(nav).not.toContain("analysis");
  });

  it("shows a user with no project role only the unscoped items", () => {
    const nav = navigationFor({}).map((n) => n.key);
    expect(nav).toEqual(["overview", "projects"]);
  });
});

group("denialReason", () => {
  it("explains non-membership", () => {
    expect(denialReason({}, "network.edit")).toMatch(/not a member/i);
  });

  it("returns null when the action is permitted", () => {
    expect(denialReason({ projectRole: "project_manager" }, "network.edit")).toBeNull();
  });

  it("names the role held and the roles that would be needed", () => {
    const reason = denialReason({ projectRole: "surveyor" }, "data.review");
    expect(reason).toMatch(/Field Surveyor/);
    expect(reason).toMatch(/Project Manager/);
  });

  it("sorts the named roles by seniority", () => {
    const reason = denialReason({ projectRole: "viewer" }, "analysis.run");
    // Project Manager outranks Transportation Engineer, which outranks Analyst.
    expect(reason.indexOf("Project Manager")).toBeLessThan(
      reason.indexOf("Transportation Engineer")
    );
    expect(reason.indexOf("Transportation Engineer")).toBeLessThan(
      reason.indexOf("Data Analyst")
    );
  });
});

group("capabilitiesFor and sortRoles", () => {
  it("lists a role's capabilities", () => {
    const caps = capabilitiesFor("analyst").map((c) => c.key);
    expect(caps).toContain("analysis.run");
    expect(caps).not.toContain("network.edit");
  });

  it("returns nothing for a null role", () => {
    expect(capabilitiesFor(null)).toEqual([]);
  });

  it("orders roles from most to least senior", () => {
    expect(sortRoles(["viewer", "project_manager", "surveyor", "engineer"])).toEqual([
      "project_manager",
      "engineer",
      "surveyor",
      "viewer",
    ]);
  });
});
