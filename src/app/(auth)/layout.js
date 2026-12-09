import Link from "next/link";
import { TraffixLogo } from "@/components/layout/brand.js";

/**
 * Authentication layout.
 *
 * Two columns on wide screens: the form, and a panel stating what the platform
 * is. The panel is informative rather than decorative — someone arriving at a
 * sign-in page from an invitation link should be able to tell what they are
 * signing in to.
 */
export default function AuthLayout({ children }) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Form column */}
      <div className="flex flex-1 flex-col justify-center px-4 py-10 sm:px-6 lg:px-12">
        <div className="mx-auto w-full max-w-sm">
          <Link href="/" className="mb-8 inline-block">
            <TraffixLogo />
          </Link>
          {children}
        </div>
      </div>

      {/* Context column */}
      <aside className="hidden bg-navy-900 lg:flex lg:w-[28rem] lg:flex-col lg:justify-center lg:px-12">
        <p className="text-data-sm font-semibold uppercase tracking-wide text-engineering-300">
          Traffix
        </p>
        <h2 className="mt-3 text-2xl font-semibold leading-tight text-white">
          From field data to engineering decisions.
        </h2>
        <p className="mt-4 text-data-sm leading-relaxed text-navy-200">
          An integrated environment for transportation engineering studies:
          survey design, offline field collection, data quality management,
          engineering analysis, GIS, scenario evaluation and technical
          reporting.
        </p>

        <ul className="mt-8 space-y-3">
          {[
            "Configurable survey instruments for demand, OD, speed-delay and traffic counts",
            "Offline-first field collection with duplicate-safe synchronisation",
            "Documented engineering calculations with stated assumptions",
            "Every derived result traceable to its source observations",
          ].map((item) => (
            <li key={item} className="flex gap-2.5 text-data-sm text-navy-100">
              <span
                aria-hidden
                className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-engineering-400"
              />
              <span className="leading-relaxed">{item}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
