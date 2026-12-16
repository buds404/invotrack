import { CalendarClock, KeyRound, Mail, Send, Store } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Link } from "react-router";

import { useToast } from "../components/Toast";
import { Badge, Button, Card, CardHeader, DescriptionList, Input, PageHeader } from "../components/ui";
import { useAuth } from "../lib/auth";
import { formatDate } from "../lib/format";
import { useSettings, useTestEmail } from "../lib/queries";

function Section({
  icon,
  title,
  description,
  flush = false,
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <span className="text-ink-3">{icon}</span>
            {title}
          </span>
        }
        description={description}
      />
      {flush ? children : <div className="px-5 py-4">{children}</div>}
    </Card>
  );
}

export function SettingsPage() {
  const { data: s } = useSettings();
  const { user } = useAuth();
  const test = useTestEmail();
  const toast = useToast();
  const [to, setTo] = useState("");

  return (
    <>
      <PageHeader
        title="Settings"
        description={
          <>
            Business, email and schedule settings come from the <span className="font-medium text-ink-2">.env</span>{" "}
            file, so secrets never pass through the browser. Edit it and restart to change them.
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          icon={<Mail className="size-4" />}
          title="Email delivery"
          description="Where reminder emails are sent from"
          flush
        >
          {s && (
            <>
              <div className="border-b border-line px-5 py-4">
                {s.demo_mode ? (
                  <div className="rounded-lg bg-accent-bg px-4 py-3 text-[13px]">
                    <div className="font-medium text-accent-ink">Demo: no email is ever sent</div>
                    <div className="mt-0.5 text-ink-2">
                      Reminders are written to Email activity so you can read them, but nothing leaves the app. All data
                      is made up and resets every night.
                    </div>
                  </div>
                ) : s.mail_is_test_inbox ? (
                  <div className="rounded-lg bg-soon-bg px-4 py-3 text-[13px]">
                    <div className="font-medium text-soon">Test inbox: emails don't reach clients</div>
                    <div className="mt-0.5 text-ink-2">
                      Mail goes to Mailpit. Open <span>http://localhost:8025</span> to read it. Add a real SMTP server
                      in <span>.env</span> to go live.
                    </div>
                  </div>
                ) : (
                  <Badge tone="ok">Live: emails are delivered to clients</Badge>
                )}
              </div>
              <DescriptionList
                items={[
                  { label: "From", value: s.mail_from },
                  { label: "Reply-To", value: s.mail_reply_to || <span className="text-ink-4">Same as From</span> },
                  // The demo has no mail server, so its connection details mean nothing there.
                  ...(s.demo_mode
                    ? []
                    : [
                        {
                          label: "SMTP server",
                          value: (
                            <span>
                              {s.smtp_host}:{s.smtp_port}
                            </span>
                          ),
                        },
                        {
                          label: "Encryption",
                          value: s.smtp_security === "none" ? "None" : s.smtp_security.toUpperCase(),
                        },
                        { label: "Sign-in", value: s.smtp_auth ? "Username and password (hidden)" : "None" },
                      ]),
                ]}
              />
              <form
                className="flex gap-2 border-t border-line px-5 py-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  test.mutate(to, {
                    onSuccess: (r) => toast(r.detail),
                    onError: (e) => toast(e.message, "bad"),
                  });
                }}
              >
                <Input
                  type="email"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder={user.email}
                  aria-label="Send test email to"
                />
                <Button type="submit" icon={<Send className="size-3.5" />} loading={test.isPending}>
                  Send test
                </Button>
              </form>
            </>
          )}
        </Section>

        <div className="space-y-6">
          <Section icon={<CalendarClock className="size-4" />} title="Daily check" flush>
            {s && (
              <DescriptionList
                items={[
                  {
                    label: "Status",
                    value: s.scheduler_enabled ? <Badge tone="ok">On</Badge> : <Badge tone="muted">Off</Badge>,
                  },
                  { label: "Runs at", value: `${s.reminder_time} every day` },
                  { label: "Time zone", value: s.timezone },
                  { label: "Today", value: formatDate(s.today) },
                ]}
              />
            )}
          </Section>
          <Section icon={<Store className="size-4" />} title="Business" flush>
            {s && (
              <DescriptionList
                items={[
                  { label: "Name", value: s.business_name },
                  { label: "Currency", value: s.currency },
                  { label: "Version", value: s.version },
                ]}
              />
            )}
          </Section>
        </div>

        <div className="lg:col-span-2">
          <Section
            icon={<KeyRound className="size-4" />}
            title="Your account"
            description={`Signed in as ${user.name} (${user.email})`}
          >
            <p className="text-[13px] text-ink-3">
              Your name, sign-in email and password are on{" "}
              <Link to="/profile" className="font-semibold text-ink-2 hover:text-ink hover:underline">
                your profile
              </Link>
              .
            </p>
          </Section>
        </div>
      </div>
    </>
  );
}
