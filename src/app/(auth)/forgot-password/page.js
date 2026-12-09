import Link from "next/link";
import { ForgotPasswordForm } from "./forgot-password-form.js";

export const metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight text-navy-900">
        Reset your password
      </h1>
      <p className="mt-1.5 text-data-sm text-ink-500">
        Enter your email address and we will send you a link to set a new
        password.
      </p>

      <ForgotPasswordForm className="mt-6" />

      <p className="mt-6 text-data-sm text-ink-500">
        <Link
          href="/login"
          className="font-medium text-engineering-600 underline underline-offset-2 hover:text-engineering-700"
        >
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
