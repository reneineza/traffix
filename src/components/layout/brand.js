import { cn } from "@/lib/utils.js";

/**
 * Traffix wordmark.
 *
 * The mark is a stylised road alignment: three stacked segments that step
 * across, suggesting a corridor seen in plan. Drawn as inline SVG so it stays
 * crisp at any size and inherits the surrounding colour.
 */
export function TraffixMark({ className, ...props }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-6", className)}
      aria-hidden
      {...props}
    >
      {/* Corridor alignment */}
      <path
        d="M3 19.5h5.5a3 3 0 0 0 3-3v-4a3 3 0 0 1 3-3H21"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
      />
      {/* Survey points along the corridor */}
      <circle cx="3" cy="19.5" r="2.1" fill="currentColor" />
      <circle cx="21" cy="9.5" r="2.1" fill="currentColor" />
      <circle cx="11.5" cy="14.5" r="1.5" fill="currentColor" opacity="0.55" />
    </svg>
  );
}

export function TraffixLogo({ className, showTagline = false, inverted = false }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <TraffixMark className={inverted ? "text-engineering-300" : "text-engineering-600"} />
      <div className="min-w-0 leading-none">
        <p
          className={cn(
            "text-base font-semibold tracking-tight",
            inverted ? "text-white" : "text-navy-900"
          )}
        >
          Traffix
        </p>
        {showTagline ? (
          <p
            className={cn(
              "mt-1 text-data-xs",
              inverted ? "text-navy-200" : "text-ink-500"
            )}
          >
            From Field Data to Engineering Decisions
          </p>
        ) : null}
      </div>
    </div>
  );
}
