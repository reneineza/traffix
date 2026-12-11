"use server";

/**
 * Authentication Server Actions.
 *
 * All credential handling happens here, on the server. Each action returns a
 * plain state object consumed by `useActionState` in the form component, so
 * errors render inline without a client-side auth library.
 */

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import * as z from "zod";

import { createClient } from "@/lib/supabase/server.js";
import { isSupabaseConfigured } from "@/lib/supabase/config.js";
import { claimPendingInvitations } from "@/lib/auth/guards.js";

const NOT_CONFIGURED = {
  error:
    "Traffix is not connected to a database yet. Add your Supabase credentials to .env.local and restart the server.",
};

const emailSchema = z.string().trim().min(1, "Enter your email address").pipe(z.email("Enter a valid email address"));

const signUpSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(120, "That name is too long"),
  email: emailSchema,
  password: z
    .string()
    .min(8, "Use at least 8 characters")
    .max(200, "That password is too long"),
});

const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password"),
});

/** Collect zod issues into { field: message }. */
function fieldErrors(error) {
  const out = {};
  for (const issue of error.issues ?? []) {
    const key = issue.path?.[0];
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

export async function signUpAction(_prevState, formData) {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;

  const parsed = signUpSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { fieldErrors: fieldErrors(parsed.error) };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      // Mirrored into public.profiles by the on_auth_user_created trigger.
      data: { full_name: parsed.data.fullName },
    },
  });

  if (error) {
    return { error: error.message };
  }

  // With e-mail confirmation enabled, no session is returned and the user must
  // confirm first. Telling them plainly beats a silent redirect to a login
  // page that will reject them.
  if (!data.session) {
    return {
      success: true,
      needsConfirmation: true,
      message: `We have sent a confirmation link to ${parsed.data.email}. Open it to activate your account, then sign in.`,
    };
  }

  // A session was returned, so e-mail confirmation is off and the account is
  // usable now. Claim invitations before the first page renders, so an invited
  // student lands on their project rather than an empty dashboard.
  await claimPendingInvitations();

  revalidatePath("/", "layout");
  redirect("/overview");
}

export async function signInAction(_prevState, formData) {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;

  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { fieldErrors: fieldErrors(parsed.error) };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    // Deliberately not distinguishing "no such account" from "wrong password":
    // that distinction tells an attacker which addresses are registered.
    return { error: "That email address and password do not match an account." };
  }

  // Pick up any invitation addressed to this e-mail. Someone invited before
  // they had an account joins here, on their first sign-in; the signup trigger
  // cannot always do it, because it runs before a session exists.
  await claimPendingInvitations();

  const next = formData.get("next");
  const target =
    typeof next === "string" && next.startsWith("/") && !next.startsWith("//")
      ? next
      : "/overview";

  revalidatePath("/", "layout");
  redirect(target);
}

export async function signOutAction() {
  if (!isSupabaseConfigured()) redirect("/");

  const supabase = await createClient();
  await supabase.auth.signOut();

  revalidatePath("/", "layout");
  redirect("/login");
}

export async function requestPasswordResetAction(_prevState, formData) {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;

  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) {
    return { fieldErrors: { email: parsed.error.issues[0]?.message } };
  }

  const supabase = await createClient();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${siteUrl}/reset-password`,
  });

  // Always report success. Revealing whether an address is registered would
  // turn this form into an account-enumeration tool.
  return {
    success: true,
    message:
      "If that email address has a Traffix account, a password reset link is on its way.",
  };
}
