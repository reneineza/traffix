"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signInAction } from "../actions.js";
import {
  Alert,
  Button,
  FieldMessage,
  Input,
  Label,
} from "@/components/ui/index.js";

export function SignInForm({ next = null, className }) {
  const [state, formAction, pending] = useActionState(signInAction, {});

  return (
    <form action={formAction} className={className} noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}

      {state?.error ? (
        <Alert tone="danger" className="mb-4">
          {state.error}
        </Alert>
      ) : null}

      <div className="space-y-4">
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
            aria-describedby={state?.fieldErrors?.email ? "email-error" : undefined}
          />
          <FieldMessage>
            {state?.fieldErrors?.email ? (
              <span id="email-error">{state.fieldErrors.email}</span>
            ) : null}
          </FieldMessage>
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="password" required>
              Password
            </Label>
            <Link
              href="/forgot-password"
              className="text-data-xs text-engineering-600 underline underline-offset-2 hover:text-engineering-700"
            >
              Forgotten?
            </Link>
          </div>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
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
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
