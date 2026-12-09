/**
 * Traffix UI primitives.
 *
 * A small, deliberately plain set of components. Everything here is a Server
 * Component unless it needs state, so the interface ships as little JavaScript
 * as the design allows.
 *
 * Conventions:
 *   - Colour comes from the design tokens in globals.css, never arbitrary hex.
 *   - Numeric cells carry `tabular` so digits align down a column.
 *   - Missing data renders as an em dash, never as zero.
 */

import { cn } from "@/lib/utils.js";

/* ========================================================================== */
/* Panel — the standard content container                                     */
/* ========================================================================== */

export function Panel({ className, children, ...props }) {
  return (
    <section
      className={cn(
        "rounded-panel border border-border-subtle bg-surface shadow-panel",
        className
      )}
      {...props}
    >
      {children}
    </section>
  );
}

export function PanelHeader({ className, children, actions, ...props }) {
  return (
    <header
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle px-4 py-3",
        className
      )}
      {...props}
    >
      <div className="min-w-0">{children}</div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function PanelTitle({ className, children, as: Tag = "h2", ...props }) {
  return (
    <Tag
      className={cn("text-sm font-semibold text-navy-900", className)}
      {...props}
    >
      {children}
    </Tag>
  );
}

export function PanelDescription({ className, children, ...props }) {
  return (
    <p className={cn("mt-0.5 text-data-sm text-ink-500", className)} {...props}>
      {children}
    </p>
  );
}

export function PanelBody({ className, children, ...props }) {
  return (
    <div className={cn("px-4 py-4", className)} {...props}>
      {children}
    </div>
  );
}

export function PanelFooter({ className, children, ...props }) {
  return (
    <footer
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-sunken px-4 py-2.5",
        className
      )}
      {...props}
    >
      {children}
    </footer>
  );
}

/* ========================================================================== */
/* Button                                                                     */
/* ========================================================================== */

const BUTTON_VARIANTS = {
  primary:
    "bg-engineering-600 text-white hover:bg-engineering-700 active:bg-engineering-800 disabled:bg-engineering-600/50",
  secondary:
    "bg-surface text-navy-900 border border-border-strong hover:bg-ink-50 active:bg-ink-100",
  subtle: "bg-ink-100 text-ink-700 hover:bg-ink-200 active:bg-ink-300",
  ghost: "text-ink-600 hover:bg-ink-100 hover:text-navy-900",
  danger: "bg-clay-600 text-white hover:bg-clay-700 active:bg-clay-800",
  success: "bg-moss-500 text-white hover:bg-moss-600 active:bg-moss-700",
};

const BUTTON_SIZES = {
  sm: "h-7 px-2.5 text-data-sm gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-11 px-5 text-sm gap-2",
  // Field sizing: large touch target for one-handed use on a phone.
  field: "h-14 px-5 text-base gap-2.5 font-medium",
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  children,
  ...props
}) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center rounded-control font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-60",
        BUTTON_VARIANTS[variant] ?? BUTTON_VARIANTS.secondary,
        BUTTON_SIZES[size] ?? BUTTON_SIZES.md,
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/** Anchor styled as a button, for navigation rather than action. */
export function LinkButton({
  variant = "secondary",
  size = "md",
  className,
  children,
  ...props
}) {
  return (
    <a
      className={cn(
        "inline-flex items-center justify-center rounded-control font-medium transition-colors",
        BUTTON_VARIANTS[variant] ?? BUTTON_VARIANTS.secondary,
        BUTTON_SIZES[size] ?? BUTTON_SIZES.md,
        className
      )}
      {...props}
    >
      {children}
    </a>
  );
}

/* ========================================================================== */
/* Badge                                                                      */
/* ========================================================================== */

const BADGE_TONES = {
  neutral: "bg-ink-100 text-ink-700 ring-ink-200",
  info: "bg-engineering-50 text-engineering-800 ring-engineering-200",
  success: "bg-moss-50 text-moss-700 ring-moss-200",
  warning: "bg-amber-50 text-amber-800 ring-amber-200",
  danger: "bg-clay-50 text-clay-700 ring-clay-200",
  navy: "bg-navy-50 text-navy-800 ring-navy-200",
};

export function Badge({ tone = "neutral", className, children, ...props }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-control px-1.5 py-0.5 text-data-xs font-medium ring-1 ring-inset",
        BADGE_TONES[tone] ?? BADGE_TONES.neutral,
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/* ========================================================================== */
/* Confidence badge                                                           */
/* ========================================================================== */

/**
 * Renders the confidence qualifier that accompanies every engineering result.
 *
 * This component exists so that a metric cannot be displayed without its
 * qualifier: the analysis pages render it next to every headline figure, and
 * the tone makes an estimated or insufficient result visually distinct from a
 * measured one at a glance.
 */
export function ConfidenceBadge({ confidence, className, showLabel = true }) {
  const map = {
    measured: { tone: "success", label: "Measured", title: "Derived entirely from validated field observations." },
    partial: {
      tone: "warning",
      label: "Partial data",
      title: "Some required inputs were missing, so the scope of this result is reduced.",
    },
    estimated: {
      tone: "warning",
      label: "Estimated",
      title: "Depends on a stated assumption rather than a direct observation.",
    },
    insufficient: {
      tone: "danger",
      label: "Insufficient data",
      title: "There are not enough data to report a defensible value.",
    },
  };
  const entry = map[confidence] ?? {
    tone: "neutral",
    label: "Unknown",
    title: "Confidence has not been determined.",
  };

  return (
    <Badge tone={entry.tone} className={className} title={entry.title}>
      <span aria-hidden className="inline-block size-1.5 rounded-full bg-current opacity-70" />
      {showLabel ? entry.label : null}
    </Badge>
  );
}

/** Observation review status, with consistent colour across the app. */
export function StatusBadge({ status, className }) {
  const map = {
    raw: { tone: "neutral", label: "Raw" },
    flagged: { tone: "warning", label: "Flagged" },
    corrected: { tone: "info", label: "Corrected" },
    validated: { tone: "success", label: "Validated" },
    rejected: { tone: "danger", label: "Rejected" },
    // Project statuses
    planning: { tone: "neutral", label: "Planning" },
    active: { tone: "info", label: "Active" },
    fieldwork: { tone: "info", label: "Fieldwork" },
    analysis: { tone: "info", label: "Analysis" },
    reporting: { tone: "info", label: "Reporting" },
    completed: { tone: "success", label: "Completed" },
    archived: { tone: "neutral", label: "Archived" },
    // Task statuses
    assigned: { tone: "neutral", label: "Assigned" },
    in_progress: { tone: "info", label: "In progress" },
    submitted: { tone: "info", label: "Submitted" },
    complete: { tone: "success", label: "Complete" },
    cancelled: { tone: "neutral", label: "Cancelled" },
    // Issue severities
    error: { tone: "danger", label: "Error" },
    warning: { tone: "warning", label: "Warning" },
    info: { tone: "info", label: "Info" },
    open: { tone: "warning", label: "Open" },
    resolved: { tone: "success", label: "Resolved" },
    dismissed: { tone: "neutral", label: "Dismissed" },
  };
  const entry = map[status] ?? { tone: "neutral", label: status ?? "Unknown" };
  return (
    <Badge tone={entry.tone} className={className}>
      {entry.label}
    </Badge>
  );
}

/* ========================================================================== */
/* Stat tile                                                                  */
/* ========================================================================== */

/**
 * A single headline figure.
 *
 * `value` of null renders an em dash and, where `unavailableReason` is given,
 * explains why. A tile never shows 0 for missing data: a dashboard of zeroes
 * reads as a finding, which is exactly the misreading to avoid.
 */
export function StatTile({
  label,
  value,
  unit = null,
  hint = null,
  unavailableReason = null,
  tone = "default",
  confidence = null,
  className,
}) {
  const available = value !== null && value !== undefined && value !== "";

  const toneClasses = {
    default: "text-navy-900",
    positive: "text-moss-600",
    negative: "text-clay-600",
    caution: "text-amber-600",
  };

  return (
    <div
      className={cn(
        "rounded-panel border border-border-subtle bg-surface px-4 py-3",
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-data-xs font-medium uppercase tracking-wide text-ink-500">
          {label}
        </p>
        {confidence ? <ConfidenceBadge confidence={confidence} showLabel={false} /> : null}
      </div>

      <p
        className={cn(
          "mt-1.5 flex items-baseline gap-1 tabular",
          available ? "text-2xl font-semibold" : "text-2xl font-normal text-ink-400",
          available ? (toneClasses[tone] ?? toneClasses.default) : null
        )}
      >
        {available ? value : "—"}
        {available && unit ? (
          <span className="text-sm font-normal text-ink-500">{unit}</span>
        ) : null}
      </p>

      {available && hint ? (
        <p className="mt-1 text-data-xs text-ink-500">{hint}</p>
      ) : null}

      {!available && unavailableReason ? (
        <p className="mt-1 text-data-xs leading-snug text-ink-500">{unavailableReason}</p>
      ) : null}
    </div>
  );
}

/* ========================================================================== */
/* Table                                                                      */
/* ========================================================================== */

export function Table({ className, children, ...props }) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table
        className={cn("w-full border-collapse text-left text-data-sm", className)}
        {...props}
      >
        {children}
      </table>
    </div>
  );
}

export function THead({ className, children, ...props }) {
  return (
    <thead
      className={cn("border-b border-border-subtle bg-surface-sunken", className)}
      {...props}
    >
      {children}
    </thead>
  );
}

export function TH({ className, numeric = false, children, ...props }) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap px-3 py-2 text-data-xs font-semibold uppercase tracking-wide text-ink-600",
        numeric && "numeric text-right",
        className
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function TBody({ className, children, ...props }) {
  return (
    <tbody className={cn("divide-y divide-border-subtle", className)} {...props}>
      {children}
    </tbody>
  );
}

export function TR({ className, children, ...props }) {
  return (
    <tr className={cn("hover:bg-surface-sunken/70", className)} {...props}>
      {children}
    </tr>
  );
}

export function TD({ className, numeric = false, children, ...props }) {
  return (
    <td
      className={cn("px-3 py-2 align-top text-ink-700", numeric && "numeric text-right", className)}
      {...props}
    >
      {children}
    </td>
  );
}

/* ========================================================================== */
/* Alert                                                                      */
/* ========================================================================== */

const ALERT_TONES = {
  info: "border-engineering-200 bg-engineering-50 text-engineering-900",
  success: "border-moss-200 bg-moss-50 text-moss-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  danger: "border-clay-200 bg-clay-50 text-clay-800",
  neutral: "border-border-subtle bg-surface-sunken text-ink-700",
};

export function Alert({ tone = "info", title = null, className, children, ...props }) {
  return (
    <div
      className={cn(
        "rounded-panel border px-3.5 py-3 text-data-sm leading-relaxed",
        ALERT_TONES[tone] ?? ALERT_TONES.info,
        className
      )}
      {...props}
    >
      {title ? <p className="mb-1 font-semibold">{title}</p> : null}
      {children}
    </div>
  );
}

/* ========================================================================== */
/* Limitations panel                                                          */
/* ========================================================================== */

/**
 * Renders the limitations and assumptions that accompany an analysis result.
 *
 * Every analysis page shows this next to its figures. It is not an optional
 * detail view: the caveats are part of the result, and a reader who sees the
 * numbers must see what they rest on.
 */
export function LimitationsPanel({ result, className, title = "Limitations and assumptions" }) {
  const limitations = result?.limitations ?? [];
  const assumptions = Object.entries(result?.assumptions ?? {});

  if (limitations.length === 0 && assumptions.length === 0) {
    return (
      <Alert tone="success" className={className} title="No limitations recorded">
        Every input this analysis needs was present in the validated
        observations, and no assumptions were required.
      </Alert>
    );
  }

  return (
    <Panel className={className}>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
        <PanelDescription>
          These qualifications are part of the result. Carry them into any
          report that uses these figures.
        </PanelDescription>
      </PanelHeader>
      <PanelBody className="space-y-4">
        {limitations.length > 0 ? (
          <div>
            <h3 className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
              Limitations
            </h3>
            <ul className="space-y-1.5">
              {limitations.map((text, i) => (
                <li
                  key={i}
                  className="flex gap-2 text-data-sm leading-relaxed text-ink-700"
                >
                  <span aria-hidden className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {assumptions.length > 0 ? (
          <div>
            <h3 className="mb-1.5 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
              Assumptions used
            </h3>
            <dl className="space-y-2">
              {assumptions.map(([key, a]) => (
                <div
                  key={key}
                  className="rounded-control border border-border-subtle bg-surface-sunken px-3 py-2"
                >
                  <dt className="flex items-baseline gap-2 text-data-sm font-medium text-navy-900">
                    <span>{humanKey(key)}</span>
                    <span className="tabular text-engineering-700">
                      {String(a?.value ?? "—")}
                      {a?.unit ? ` ${a.unit}` : ""}
                    </span>
                  </dt>
                  {a?.source ? (
                    <dd className="mt-0.5 text-data-xs leading-relaxed text-ink-500">
                      Source: {a.source}
                    </dd>
                  ) : null}
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function humanKey(key) {
  return String(key)
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

/* ========================================================================== */
/* Provenance panel                                                           */
/* ========================================================================== */

/**
 * Shows which observations produced a result, and what was set aside.
 *
 * This is the visible half of the traceability requirement: a derived figure
 * should always be answerable to "which records is this from?".
 */
export function ProvenancePanel({ result, className }) {
  const p = result?.provenance ?? {};
  const excluded = Object.entries(p.excludedReasons ?? {});

  return (
    <Panel className={className}>
      <PanelHeader>
        <PanelTitle>Data provenance</PanelTitle>
        <PanelDescription>
          The observation pool behind this result.
        </PanelDescription>
      </PanelHeader>
      <PanelBody className="space-y-3">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-data-xs uppercase tracking-wide text-ink-500">
              Observations used
            </dt>
            <dd className="tabular mt-0.5 text-lg font-semibold text-navy-900">
              {(p.includedCount ?? 0).toLocaleString("en-GB")}
            </dd>
          </div>
          <div>
            <dt className="text-data-xs uppercase tracking-wide text-ink-500">
              Set aside
            </dt>
            <dd className="tabular mt-0.5 text-lg font-semibold text-ink-600">
              {(p.excludedCount ?? 0).toLocaleString("en-GB")}
            </dd>
          </div>
          <div>
            <dt className="text-data-xs uppercase tracking-wide text-ink-500">
              Method
            </dt>
            <dd className="mt-0.5 font-mono text-data-xs text-ink-700">
              {result?.methodRef ?? "—"}
            </dd>
          </div>
        </dl>

        {excluded.length > 0 ? (
          <div>
            <h3 className="mb-1 text-data-xs font-semibold uppercase tracking-wide text-ink-600">
              Why records were set aside
            </h3>
            <ul className="space-y-1">
              {excluded.map(([reason, count]) => (
                <li key={reason} className="flex justify-between gap-3 text-data-sm text-ink-700">
                  <span>{explainExclusion(reason)}</span>
                  <span className="tabular font-medium">{count}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function explainExclusion(reason) {
  const [kind, value] = String(reason).split(":");
  if (kind === "status") {
    const map = {
      raw: "Awaiting review (not yet validated)",
      flagged: "Has an open data quality issue",
      rejected: "Rejected during review",
      corrected: "Corrected",
      validated: "Validated",
    };
    return map[value] ?? `Status: ${value}`;
  }
  if (kind === "missing") return `Missing ${value}`;
  return reason;
}

/* ========================================================================== */
/* Empty state                                                                */
/* ========================================================================== */

/**
 * Empty states explain what is missing and what to do about it. A bare
 * "No data" tells the user nothing they did not already know.
 */
export function EmptyState({
  title,
  description = null,
  action = null,
  icon: Icon = null,
  className,
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-panel border border-dashed border-border-strong bg-surface-sunken px-6 py-10 text-center",
        className
      )}
    >
      {Icon ? (
        <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-ink-100 text-ink-500">
          <Icon className="size-5" aria-hidden />
        </span>
      ) : null}
      <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-md text-data-sm leading-relaxed text-ink-500">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ========================================================================== */
/* Page header                                                                */
/* ========================================================================== */

export function PageHeader({ title, description = null, actions = null, breadcrumb = null, className }) {
  return (
    <div className={cn("mb-5", className)}>
      {breadcrumb ? <div className="mb-1.5">{breadcrumb}</div> : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-navy-900">{title}</h1>
          {description ? (
            <p className="mt-1 max-w-3xl text-data-sm leading-relaxed text-ink-500">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

/* ========================================================================== */
/* Form controls                                                              */
/* ========================================================================== */

export function Label({ className, children, hint = null, required = false, ...props }) {
  return (
    <label className={cn("block", className)} {...props}>
      <span className="flex items-baseline gap-1.5 text-data-sm font-medium text-navy-900">
        {children}
        {required ? (
          <span className="text-clay-600" title="Required">
            *
          </span>
        ) : null}
      </span>
      {hint ? (
        <span className="mt-0.5 block text-data-xs leading-relaxed text-ink-500">{hint}</span>
      ) : null}
    </label>
  );
}

const CONTROL_BASE =
  "w-full rounded-control border bg-surface px-2.5 text-sm text-ink-800 placeholder:text-ink-400 disabled:cursor-not-allowed disabled:bg-ink-50 disabled:text-ink-500";

export function Input({ className, invalid = false, fieldSize = "md", ...props }) {
  const sizes = { md: "h-9", lg: "h-11", field: "h-14 px-4 text-base" };
  return (
    <input
      className={cn(
        CONTROL_BASE,
        sizes[fieldSize] ?? sizes.md,
        invalid ? "border-clay-400 ring-1 ring-clay-200" : "border-border-strong",
        className
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
}

export function Textarea({ className, invalid = false, rows = 3, ...props }) {
  return (
    <textarea
      rows={rows}
      className={cn(
        CONTROL_BASE,
        "py-2 leading-relaxed",
        invalid ? "border-clay-400 ring-1 ring-clay-200" : "border-border-strong",
        className
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
}

export function Select({ className, invalid = false, fieldSize = "md", children, ...props }) {
  const sizes = { md: "h-9", lg: "h-11", field: "h-14 px-4 text-base" };
  return (
    <select
      className={cn(
        CONTROL_BASE,
        sizes[fieldSize] ?? sizes.md,
        "pr-8",
        invalid ? "border-clay-400 ring-1 ring-clay-200" : "border-border-strong",
        className
      )}
      aria-invalid={invalid || undefined}
      {...props}
    >
      {children}
    </select>
  );
}

/** Inline field error or warning, rendered beneath the control. */
export function FieldMessage({ severity = "error", children, className }) {
  if (!children) return null;
  return (
    <p
      className={cn(
        "mt-1 flex items-start gap-1.5 text-data-xs leading-relaxed",
        severity === "error" ? "text-clay-700" : "text-amber-700",
        className
      )}
    >
      <span aria-hidden className="mt-1 inline-block size-1.5 shrink-0 rounded-full bg-current" />
      <span>{children}</span>
    </p>
  );
}

/* ========================================================================== */
/* Misc                                                                       */
/* ========================================================================== */

export function Skeleton({ className }) {
  return (
    <div
      className={cn("animate-pulse rounded-control bg-ink-100", className)}
      aria-hidden
    />
  );
}

/** Thin divider with an optional centred label. */
export function Divider({ label = null, className }) {
  if (!label) {
    return <hr className={cn("border-t border-border-subtle", className)} />;
  }
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <span className="h-px flex-1 bg-border-subtle" />
      <span className="text-data-xs font-medium uppercase tracking-wide text-ink-500">
        {label}
      </span>
      <span className="h-px flex-1 bg-border-subtle" />
    </div>
  );
}

/** Key/value description row, used throughout detail panels. */
export function DescriptionRow({ label, children, className }) {
  return (
    <div className={cn("flex flex-wrap items-baseline justify-between gap-2 py-1.5", className)}>
      <dt className="text-data-sm text-ink-500">{label}</dt>
      <dd className="text-data-sm font-medium text-navy-900">{children ?? "—"}</dd>
    </div>
  );
}

/** Progress bar. `value` and `max` in the same units. */
export function Progress({ value, max = 100, tone = "info", className, label = null }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (Number(value) / Number(max)) * 100)) : 0;
  const tones = {
    info: "bg-engineering-600",
    success: "bg-moss-500",
    warning: "bg-amber-500",
    danger: "bg-clay-500",
  };
  return (
    <div className={className}>
      {label ? (
        <div className="mb-1 flex items-baseline justify-between gap-2 text-data-xs text-ink-600">
          <span>{label}</span>
          <span className="tabular font-medium">{Math.round(pct)}%</span>
        </div>
      ) : null}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-ink-200"
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn("h-full rounded-full transition-[width]", tones[tone] ?? tones.info)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
