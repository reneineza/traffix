import Link from "next/link";
import { SignInForm } from "./sign-in-form.js";
import { Alert } from "@/components/ui/index.js";
import { isSupabaseConfigured } from "@/lib/supabase/config.js";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }) {
  // searchParams is a Promise in Next.js 16 and must be awaited.
  const params = await searchParams;
  const next = typeof params?.next === "string" ? params.next : null;

  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight text-navy-900">
        Sign in to Traffix
      </h1>
      <p className="mt-1.5 text-data-sm text-ink-500">
        Enter the email address and password for your account.
      </p>

      {!isSupabaseConfigured() ? (
        <Alert tone="warning" className="mt-5" title="Database not connected">
          Sign-in is unavailable until Supabase credentials are configured. See{" "}
          <Link href="/setup" className="font-medium underline underline-offset-2">
            the setup guide
          </Link>
          .
        </Alert>
      ) : null}

      <SignInForm next={next} className="mt-6" />

      <p className="mt-6 text-data-sm text-ink-500">
        Do not have an account?{" "}
        <Link
          href="/signup"
          className="font-medium text-engineering-600 underline underline-offset-2 hover:text-engineering-700"
        >
          Create one
        </Link>
      </p>
    </div>
  );
}
