"use client";

import { useActionState } from "react";
import { MailSearch } from "lucide-react";

import { checkForInvitationsAction } from "./actions.js";
import { Alert, Button } from "@/components/ui/index.js";

/**
 * Recovery for "I was invited but I cannot see the project".
 *
 * Invitations are matched by e-mail address and claimed at sign-in. If one is
 * sent after the user last signed in, nothing picks it up until they sign in
 * again — which is not an obvious thing to try. This makes the retry explicit.
 */
export function InvitationCheck({ className }) {
  const [state, formAction, pending] = useActionState(
    checkForInvitationsAction,
    {}
  );

  return (
    <div className={className}>
      {state?.message ? (
        <Alert tone={state.claimed > 0 ? "success" : "neutral"} className="mb-3">
          {state.message}
        </Alert>
      ) : null}

      <form action={formAction}>
        <Button type="submit" variant="secondary" disabled={pending}>
          <MailSearch className="size-4" aria-hidden />
          {pending ? "Checking…" : "Check for invitations"}
        </Button>
      </form>
    </div>
  );
}
