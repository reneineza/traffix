"use client";

import { useActionState } from "react";
import { signUpAction } from "../actions.js";
import {
  Alert,
  Button,
  FieldMessage,
  Input,
  Label,
} from "@/components/ui/index.js";

export function SignUpForm({ className }) {
  const [state, formAction, pending] = useActionState(signUpAction, {});

  // Account created but awaiting e-mail confirmation: replace the form with
  // the instruction, rather than leaving the user to guess what happened.
  if (state?.needsConfirmation) {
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

      <div className="space-y-4">
        <div>
          <Label htmlFor="fullName" required>
            Full name
          </Label>
          <Input
            id="fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            required
            className="mt-1.5"
            invalid={Boolean(state?.fieldErrors?.fullName)}
          />
          <FieldMessage>{state?.fieldErrors?.fullName}</FieldMessage>
        </div>

        <div>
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
        </div>

        <div>
          <Label htmlFor="password" required hint="At least 8 characters.">
            Password
          </Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            className="mt-1.5"
            invalid={Boolean(state?.fieldErrors?.password)}
          />
          <FieldMessage>{state?.fieldErrors?.password}</FieldMessage>
        </div>
      </div>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        className="mt-6 w-full"
        disabled={pending}
      >
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
