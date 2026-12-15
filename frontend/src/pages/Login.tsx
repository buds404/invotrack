import { BellRing, CalendarClock, LineChart, LockKeyhole } from "lucide-react";
import { useState } from "react";

import { Logo } from "../components/Layout";
import { Button, Field, Input } from "../components/ui";
import { ApiError, send } from "../lib/api";
import type { AuthState } from "../lib/types";

const POINTS = [
  { icon: CalendarClock, title: "Checks every invoice daily", text: "Upcoming, due today and overdue, kept up to date for you." },
  { icon: BellRing, title: "Polite reminders, firmer over time", text: "3 days before, on the due date, then 7, 14 and 30 days late." },
  { icon: LineChart, title: "Know who owes what", text: "Totals owed, overdue amounts and your slowest payers at a glance." },
];

export function LoginPage({ setup, onSignedIn }: { setup: boolean; onSignedIn: (state: AuthState) => void }) {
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
        ? await send<AuthState>("POST", "/api/auth/setup", { name, email, password })
        : await send<AuthState>("POST", "/api/auth/login", { email, password });
      onSignedIn(state);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(480px,44%)]">
      <section className="hidden flex-col justify-between border-r border-line bg-canvas px-12 py-10 lg:flex">
        <Logo />
        <div className="max-w-md">
          <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em]">
            Get paid on time, without the awkward follow-ups.
          </h1>
          <ul className="mt-8 space-y-5">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3.5">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-brand-700 shadow-card">
                  <Icon className="size-4" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="font-medium">{title}</div>
                  <div className="mt-0.5 text-[13px] text-ink-3">{text}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="flex items-center gap-1.5 text-[12px] text-ink-4">
          <LockKeyhole className="size-3.5" />
          Runs on your own computer or server. Your client data stays with you.
        </p>
      </section>

      <section className="flex items-center justify-center bg-surface px-6 py-12">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h2 className="text-[20px] leading-7 font-semibold">{setup ? "Create your account" : "Sign in"}</h2>
          <p className="mt-1 text-[13px] text-ink-3">
            {setup
              ? "This is the first start, so set up the owner account. Only one account can be created this way."
              : "Welcome back. Sign in to see who owes what."}
          </p>
          <form
            className="mt-6 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {setup && (
              <Field label="Your name" htmlFor="name" error={error?.errors.name}>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required autoFocus maxLength={120} />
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
              <p className="rounded-md bg-bad-bg px-3 py-2 text-[13px] text-bad ring-1 ring-bad-line ring-inset" role="alert">
                {error.message}
              </p>
            )}
            <Button variant="primary" type="submit" className="h-9 w-full" loading={busy}>
              {setup ? "Create account" : "Sign in"}
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
}
