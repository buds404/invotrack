import { LockKeyhole } from "lucide-react";
import { useState } from "react";

import { AppIcon, Wordmark } from "../components/Layout";
import { Button, Field, Input } from "../components/ui";
import { ApiError, send } from "../lib/api";
import type { AuthState } from "../lib/types";

export function LoginPage({
  setup,
  demo = null,
  onSignedIn,
}: {
  setup: boolean;
  demo?: AuthState["demo"];
  onSignedIn: (state: AuthState) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const state = setup
        ? await send<AuthState>("POST", "/api/auth/setup", {
            name,
            email,
            password,
          })
        : await send<AuthState>("POST", "/api/auth/login", { email, password });
      onSignedIn(state);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-5 py-12">
      <div className="w-full max-w-[380px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="flex items-center gap-3">
            <AppIcon className="size-12" />
            <Wordmark className="text-[32px] leading-none" />
          </div>
          <h1 className="mt-6 text-[22px] leading-7 font-semibold tracking-[-0.02em]">
            {setup ? "Set up InvoTrack" : "Sign in to InvoTrack"}
          </h1>
          <p className="mt-1.5 text-[14px] leading-5 text-ink-3">
            {setup
              ? "Create the owner account. This screen only appears once."
              : "Track invoices and follow up on payments."}
          </p>
        </div>
        {demo && (
          <div className="mb-4 rounded-2xl border border-accent/40 bg-accent-bg p-5 text-[13px]">
            <div className="font-semibold text-accent-ink">This is a live demo</div>
            <p className="mt-1 text-ink-2">
              All clients and invoices are made up, no email is ever sent, and everything resets every night.
            </p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-ink-3">Email</dt>
              <dd className="font-medium break-all">{demo.email}</dd>
              <dt className="text-ink-3">Password</dt>
              <dd className="font-medium">{demo.password}</dd>
            </dl>
            <Button
              className="mt-4 w-full"
              onClick={() => {
                setEmail(demo.email);
                setPassword(demo.password);
              }}
            >
              Fill in the demo sign-in
            </Button>
          </div>
        )}
        <form
          className="space-y-4 rounded-2xl border border-line bg-surface p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {setup && (
            <Field label="Name" htmlFor="name" error={error?.errors.name}>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
                autoFocus
                maxLength={120}
              />
            </Field>
          )}
          <Field label="Email" htmlFor="email" error={error?.errors.email}>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
              autoFocus={!setup}
              maxLength={254}
              invalid={!!error?.errors.email}
            />
          </Field>
          <Field
            label="Password"
            htmlFor="password"
            error={error?.errors.password}
            hint={setup ? "At least 10 characters" : undefined}
          >
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={setup ? "new-password" : "current-password"}
              required
              minLength={setup ? 10 : undefined}
              maxLength={256}
            />
          </Field>
          {error && !Object.keys(error.errors).length && (
            <p className="text-[13px] text-bad" role="alert">
              {error.message}
            </p>
          )}
          <Button variant="primary" type="submit" className="h-10 w-full text-[14px]" loading={busy}>
            {setup ? "Create account" : "Sign in"}
          </Button>
        </form>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[12px] text-ink-4">
          <LockKeyhole className="size-3.5" />
          {demo
            ? "Made-up data only. Please don't enter real details."
            : "Your data stays on your own computer or server."}
        </p>
      </div>
    </div>
  );
}
