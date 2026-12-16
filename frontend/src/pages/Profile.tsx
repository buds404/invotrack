/*
 * Your profile: the person who signs in, as opposed to Settings, which is about the business
 * and how email goes out. Opened from your initial at the bottom of the side bar.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { useState, type ReactNode } from "react";

import { initial } from "../components/Layout";
import { useToast } from "../components/Toast";
import { Button, Card, CardHeader, ConfirmDialog, Dialog, Field, Input, PageHeader, Skeleton } from "../components/ui";
import { ApiError, get, send } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDate, formatDateTime, plural } from "../lib/format";
import { useSettings } from "../lib/queries";
import type { Profile } from "../lib/types";

function useProfile() {
  return useQuery({ queryKey: ["profile"], queryFn: () => get<Profile>("/api/auth/profile") });
}

function Row({ label, value, action }: { label: string; value: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5">
      <dt className="w-full text-ink-3 sm:w-44 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{value}</dd>
      {action}
    </div>
  );
}

/** Name and sign-in email. A new email needs the current password. */
function DetailsDialog({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [password, setPassword] = useState("");
  const emailChanged = email.trim().toLowerCase() !== profile.email;
  const save = useMutation({
    mutationFn: () =>
      send<Profile>("PATCH", "/api/auth/profile", {
        name,
        email: email.trim(),
        current_password: emailChanged ? password : null,
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(["profile"], saved);
      void queryClient.invalidateQueries({ queryKey: ["auth"] });
      toast("Your details were saved");
      onClose();
    },
  });
  const error = save.error instanceof ApiError ? save.error : null;

  return (
    <Dialog
      open
      onClose={onClose}
      title="Edit your details"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="profile-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="profile-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name" htmlFor="profile-name" error={error?.errors.name}>
          <Input
            id="profile-name"
            value={name}
            maxLength={120}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            required
          />
        </Field>
        <Field
          label="Email you sign in with"
          htmlFor="profile-email"
          error={error?.errors.email}
          hint="Reminder emails still go out from the business address in Settings."
        >
          <Input
            id="profile-email"
            type="email"
            value={email}
            maxLength={254}
            autoComplete="email"
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        {emailChanged && (
          <Field label="Current password" htmlFor="profile-password" hint="Needed to change your sign-in email.">
            <Input
              id="profile-password"
              type="password"
              value={password}
              autoComplete="current-password"
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
        )}
        {error && !error.errors.name && !error.errors.email && (
          <p className="text-[13px] text-bad" role="alert">
            {error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useMutation({
    mutationFn: () => send("POST", "/api/auth/password", { current_password: current, new_password: next }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      toast("Password changed. Other browsers were signed out.");
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Change your password"
      description="At least 10 characters. Changing it signs out every other browser."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="password-form" loading={change.isPending}>
            Change password
          </Button>
        </>
      }
    >
      <form
        id="password-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          change.mutate();
        }}
      >
        <Field label="Current password" htmlFor="pw-current">
          <Input
            id="pw-current"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </Field>
        <Field label="New password" htmlFor="pw-new">
          <Input
            id="pw-new"
            type="password"
            autoComplete="new-password"
            minLength={10}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            required
          />
        </Field>
        {change.error && (
          <p className="text-[13px] text-bad" role="alert">
            {change.error instanceof ApiError ? change.error.message : "The password could not be changed"}
          </p>
        )}
      </form>
    </Dialog>
  );
}

export function ProfilePage() {
  const { user, signOut } = useAuth();
  const { data: profile } = useProfile();
  const settings = useSettings().data;
  const queryClient = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<"details" | "password" | "others" | null>(null);
  const others = useMutation({
    mutationFn: () => send<Profile>("POST", "/api/auth/sign-out-others"),
    onSuccess: (saved) => {
      queryClient.setQueryData(["profile"], saved);
      toast("Every other browser was signed out");
      setDialog(null);
    },
    onError: (e) => toast(e.message, "bad"),
  });
  const locked = profile?.locked ?? false;

  return (
    <>
      <PageHeader title="Your profile" description="The account you sign in with. Business details live in Settings." />
      <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card className="p-6">
          <div className="flex size-[72px] items-center justify-center rounded-[20px] bg-rail text-[28px] font-semibold text-white">
            {initial(user.name)}
          </div>
          <div className="mt-4 text-[18px] font-semibold tracking-[-0.02em] break-words">{user.name}</div>
          <div className="text-[13px] break-words text-ink-3">{user.email}</div>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-md bg-accent-bg px-2 py-0.5 text-[12px] font-semibold text-accent-ink">Owner</span>
            {settings && (
              <span className="rounded-md bg-fill px-2 py-0.5 text-[12px] font-semibold text-ink-2">
                {settings.business_name}
              </span>
            )}
          </div>
          {locked && (
            <p className="mt-4 rounded-lg bg-accent-bg px-3.5 py-3 text-[13px] leading-5 text-accent-ink">
              Everyone shares this demo account, so it can't be changed. On your own copy of InvoTrack you can edit it
              here.
            </p>
          )}
          <Button className="mt-4 w-full" icon={<LogOut className="size-4" />} onClick={() => void signOut()}>
            Sign out
          </Button>
        </Card>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Account" />
            {profile ? (
              <dl className="divide-y divide-line text-[14px]">
                <Row
                  label="Name"
                  value={profile.name}
                  action={
                    !locked && (
                      <Button size="sm" onClick={() => setDialog("details")}>
                        Edit
                      </Button>
                    )
                  }
                />
                <Row
                  label="Email"
                  value={profile.email}
                  action={
                    !locked && (
                      <Button size="sm" onClick={() => setDialog("details")}>
                        Edit
                      </Button>
                    )
                  }
                />
                <Row
                  label="Password"
                  value={<span className="tracking-[0.1em] text-ink-3">••••••••••</span>}
                  action={
                    !locked && (
                      <Button size="sm" onClick={() => setDialog("password")}>
                        Change
                      </Button>
                    )
                  }
                />
              </dl>
            ) : (
              <Skeleton className="m-5 h-28" />
            )}
          </Card>

          <Card>
            <CardHeader title="Sign-in" />
            {profile ? (
              <dl className="divide-y divide-line text-[14px]">
                <Row label="Last sign-in" value={formatDateTime(profile.last_login_at) || "Not recorded"} />
                <Row label="Member since" value={formatDate(profile.created_at.slice(0, 10))} />
                <Row
                  label="Signed in on"
                  value={
                    profile.other_sessions
                      ? `${plural(profile.other_sessions + 1, "browser")}, including this one`
                      : "Only this browser"
                  }
                  action={
                    !locked &&
                    profile.other_sessions > 0 && (
                      <Button size="sm" onClick={() => setDialog("others")}>
                        Sign out the others
                      </Button>
                    )
                  }
                />
              </dl>
            ) : (
              <Skeleton className="m-5 h-28" />
            )}
          </Card>
        </div>
      </div>

      {dialog === "details" && profile && <DetailsDialog profile={profile} onClose={() => setDialog(null)} />}
      {dialog === "password" && <PasswordDialog onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === "others"}
        title="Sign out every other browser?"
        description="Anyone using InvoTrack with your account somewhere else will have to sign in again. This browser stays signed in."
        confirmLabel="Sign them out"
        loading={others.isPending}
        onConfirm={() => others.mutate()}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
