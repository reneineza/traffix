import Link from "next/link";
import { SignUpForm } from "./sign-up-form.js";
import { Alert } from "@/components/ui/index.js";
import { isSupabaseConfigured } from "@/lib/supabase/config.js";

export const metadata = { title: "Create account" };

export default function SignUpPage() {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight text-navy-900">
        Create your Traffix account
      </h1>
      <p className="mt-1.5 text-data-sm text-ink-500">
        If you were invited to a project, use the same email address the
        invitation was sent to and you will be added automatically.
      </p>

      {!isSupabaseConfigured() ? (
        <Alert tone="warning" className="mt-5" title="Database not connected">
          Account creation is unavailable until Supabase credentials are
          configured. See{" "}
          <Link href="/setup" className="font-medium underline underline-offset-2">
            the setup guide
          </Link>
          .
        </Alert>
      ) : null}

      <SignUpForm className="mt-6" />

      <p className="mt-6 text-data-sm text-ink-500">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-engineering-600 underline underline-offset-2 hover:text-engineering-700"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
