"use client";

import { useActionState } from "react";
import { requestPasswordResetAction } from "../actions.js";
import {
  Alert,
  Button,
  FieldMessage,
  Input,
  Label,
} from "@/components/ui/index.js";

export function ForgotPasswordForm({ className }) {
  const [state, formAction, pending] = useActionState(
    requestPasswordResetAction,
    {}
  );

  if (state?.success) {
    return (
      <Alert tone="success" className={className} title="Check your email">
        {state.message}
      </Alert>
    );
  }

  return (
    <form action={formAction} className={className} noValidate>
      {state?.error ? (
        <Alert tone="danger" className="mb-4">
          {state.error}
        </Alert>
      ) : null}

      <Label htmlFor="email" required>
        Email address
      </Label>
      <Input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        required
        className="mt-1.5"
        invalid={Boolean(state?.fieldErrors?.email)}
      />
      <FieldMessage>{state?.fieldErrors?.email}</FieldMessage>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        className="mt-6 w-full"
        disabled={pending}
      >
        {pending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
