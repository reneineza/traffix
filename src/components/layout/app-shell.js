"use client";

/**
 * Application shell: sidebar navigation, project switcher, top bar.
 *
 * A Client Component because the sidebar collapses on small screens and the
 * project switcher is interactive. The navigation items themselves are
 * computed on the server from the user's permissions and passed in, so this
 * component never decides what a user may see.
 */

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ChevronDown,
  ClipboardList,
  Database,
  FileBarChart,
  FileText,
  FolderKanban,
  GitCompareArrows,
  LayoutDashboard,
  LineChart,
  Map as MapIcon,
  Menu,
  Route as RouteIcon,
  Smartphone,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils.js";
import { PROJECT_ROLES } from "@/lib/auth/permissions.js";
import { TraffixLogo } from "./brand.js";

const ICONS = {
  LayoutDashboard,
  FolderKanban,
  ClipboardList,
  FileText,
  Route: RouteIcon,
  Map: MapIcon,
  Database,
  LineChart,
  GitCompareArrows,
  FileBarChart,
  Building2,
};

export function AppShell({
  user,
  navigation = [],
  projects = [],
  activeProject = null,
  role = null,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  // Project-scoped links are rewritten to sit under the active project, so the
  // sidebar always addresses the project the user is working in.
  const resolveHref = (item) => {
    const projectScoped = new Set([
      "fieldwork",
      "surveys",
      "network",
      "gis",
      "data",
      "analysis",
      "scenarios",
      "reports",
    ]);
    if (projectScoped.has(item.key) && activeProject) {
      return `/projects/${activeProject.id}${item.href}`;
    }
    return item.href;
  };

  const isActive = (href) => {
    if (href === "/overview") return pathname === "/overview";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-navy-900">
      {/* Brand */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-navy-800 px-4">
        <Link href="/overview" className="min-w-0" onClick={() => setMobileOpen(false)}>
          <TraffixLogo inverted />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="-mr-1 rounded-control p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <X className="size-5" />
        </button>
      </div>

      {/* Project switcher */}
      <ProjectSwitcher
        projects={projects}
        activeProject={activeProject}
        role={role}
        onNavigate={() => setMobileOpen(false)}
      />

      {/* Navigation */}
      <nav className="scroll-thin flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
        <ul className="space-y-0.5">
          {navigation.map((item) => {
            const Icon = ICONS[item.icon] ?? LayoutDashboard;
            const href = resolveHref(item);
            const active = isActive(href);
            return (
              <li key={item.key}>
                <Link
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-control px-2.5 py-2 text-data-sm font-medium transition-colors",
                    active
                      ? "bg-engineering-600 text-white"
                      : "text-navy-200 hover:bg-navy-800 hover:text-white"
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Field mode link — the mobile-first collection interface */}
      <div className="shrink-0 border-t border-navy-800 p-2">
        <Link
          href="/field"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5 rounded-control bg-navy-800 px-2.5 py-2 text-data-sm font-medium text-navy-100 transition-colors hover:bg-navy-700 hover:text-white"
        >
          <Smartphone className="size-4 shrink-0" aria-hidden />
          <span className="truncate">Field collection</span>
        </Link>
      </div>

      {/* User */}
      <div className="shrink-0 border-t border-navy-800 px-3 py-3">
        <Link
          href="/account"
          onClick={() => setMobileOpen(false)}
          className="group flex items-center gap-2.5"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-engineering-700 text-data-xs font-semibold text-white">
            {initials(user?.fullName ?? user?.email)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-data-sm font-medium text-white">
              {user?.fullName ?? "Account"}
            </span>
            <span className="block truncate text-data-xs text-navy-300">
              {role ? (PROJECT_ROLES[role]?.label ?? role) : (user?.email ?? "")}
            </span>
          </span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-sunken">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">{sidebar}</aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <>
          <div
            className="fixed inset-0 z-40 bg-navy-950/60 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] lg:hidden">
            {sidebar}
          </aside>
        </>
      ) : null}

      {/* Content */}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border-subtle bg-surface/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="-ml-1 rounded-control p-2 text-ink-600 hover:bg-ink-100 hover:text-navy-900 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="size-5" />
          </button>

          <div className="min-w-0 flex-1">
            {activeProject ? (
              <div className="min-w-0">
                <p className="truncate text-data-sm font-semibold text-navy-900">
                  {activeProject.name}
                </p>
                {activeProject.code ? (
                  <p className="truncate font-mono text-data-xs text-ink-500">
                    {activeProject.code}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-data-sm text-ink-500">
                Transportation Engineering &amp; Intelligence Platform
              </p>
            )}
          </div>
        </header>

        <main className="px-4 py-5 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

function ProjectSwitcher({ projects, activeProject, role, onNavigate }) {
  const [open, setOpen] = useState(false);

  if (projects.length === 0) {
    return (
      <div className="shrink-0 border-b border-navy-800 px-3 py-3">
        <Link
          href="/projects/new"
          onClick={onNavigate}
          className="block rounded-control border border-dashed border-navy-600 px-2.5 py-2 text-center text-data-xs text-navy-200 hover:border-navy-500 hover:text-white"
        >
          Create your first project
        </Link>
      </div>
    );
  }

  return (
    <div className="relative shrink-0 border-b border-navy-800 px-3 py-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-control bg-navy-800 px-2.5 py-2 text-left hover:bg-navy-700"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-data-xs uppercase tracking-wide text-navy-400">
            Project
          </span>
          <span className="block truncate text-data-sm font-medium text-white">
            {activeProject?.name ?? "Select a project"}
          </span>
          {role && activeProject ? (
            <span className="block truncate text-data-xs text-navy-300">
              {PROJECT_ROLES[role]?.label ?? role}
            </span>
          ) : null}
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-navy-300 transition-transform",
            open && "rotate-180"
          )}
          aria-hidden
        />
      </button>

      {open ? (
        <div className="absolute inset-x-3 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-panel border border-navy-700 bg-navy-800 py-1 shadow-overlay">
          {projects.map((p) => (
            <Link
              key={p.id}
              href={`/projects/${p.id}`}
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className={cn(
                "block px-3 py-2 text-data-sm hover:bg-navy-700",
                p.id === activeProject?.id ? "text-engineering-300" : "text-navy-100"
              )}
            >
              <span className="block truncate font-medium">{p.name}</span>
              {p.code ? (
                <span className="block truncate font-mono text-data-xs text-navy-400">
                  {p.code}
                </span>
              ) : null}
            </Link>
          ))}
          <div className="mt-1 border-t border-navy-700 pt-1">
            <Link
              href="/projects"
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className="block px-3 py-2 text-data-sm text-navy-200 hover:bg-navy-700 hover:text-white"
            >
              All projects
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function initials(name) {
  if (!name) return "?";
  const parts = String(name).trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}
