import { clsx } from "clsx";
import { Inbox, Mail, MailX, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { EmailDialog } from "../components/EmailDialog";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, CardHeader, EmptyState, Input, PageHeader, Pagination, Segmented, Skeleton } from "../components/ui";
import { formatDate, formatDateTime, plural } from "../lib/format";
import { useEmails, useRunNow, useScheduler } from "../lib/queries";
import { STEP_SHORT } from "../lib/status";

const PAGE_SIZE = 20;
type Filter = "all" | "sent" | "failed";

export function ActivityPage() {
  const [status, setStatus] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const emails = useEmails({ status, q, page, page_size: PAGE_SIZE });
  const scheduler = useScheduler();
  const run = useRunNow();
  const toast = useToast();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const data = emails.data;

  return (
    <>
      <PageHeader
        title="Email activity"
        description="Every reminder that went out, and every daily check."
        actions={
          <Button
            icon={<Play className="size-3.5" />}
            loading={run.isPending}
            onClick={() =>
              run.mutate(undefined, {
                onSuccess: (r) => toast(r.sent ? `${plural(r.sent, "reminder")} sent` : "No reminders were due"),
                onError: (e) => toast(e.message, "bad"),
              })
            }
          >
            Run check now
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 px-4 py-3">
            <Segmented
              value={status}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={[
                { value: "all", label: "All", count: data?.counts.all },
                { value: "sent", label: "Sent", count: data?.counts.sent },
                { value: "failed", label: "Failed", count: data?.counts.failed },
              ]}
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice, client, subject…"
              aria-label="Search emails"
              maxLength={100}
              className="w-full sm:w-64"
            />
          </div>
          {!data ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <EmptyState icon={<Inbox className="size-5" />} title={q || status !== "all" ? "No matching emails" : "No emails yet"}>
              {q || status !== "all" ? "Try another search or filter." : "Reminders appear here as soon as the daily check sends them."}
            </EmptyState>
          ) : (
            <>
              <ul className="divide-y divide-line/70">
                {data.items.map((email) => (
                  <li key={email.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(email.id)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle"
                    >
                      <span
                        className={clsx(
                          "flex size-8 shrink-0 items-center justify-center rounded-full",
                          email.status === "failed" ? "bg-bad-bg text-bad" : "bg-brand-50 text-brand-700",
                        )}
                      >
                        {email.status === "failed" ? <MailX className="size-4" /> : <Mail className="size-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-medium">{email.client_name}</span>
                          <span className="shrink-0 font-mono text-[12px] text-ink-3">{email.invoice_number}</span>
                        </span>
                        <span className="block truncate text-[12.5px] text-ink-3">{email.subject}</span>
                      </span>
                      <span className="hidden shrink-0 sm:block">
                        <Badge tone={email.status === "failed" ? "bad" : email.manual ? "neutral" : "brand"}>
                          {email.status === "failed" ? "Failed" : email.manual ? "Sent by hand" : STEP_SHORT[email.kind]}
                        </Badge>
                      </span>
                      <span className="w-28 shrink-0 text-right text-[12px] text-ink-3">
                        {formatDateTime(email.sent_at ?? email.created_at)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            </>
          )}
        </Card>

        <Card className="self-start">
          <CardHeader
            title="Daily checks"
            description={
              scheduler.data
                ? scheduler.data.enabled
                  ? `Every day at ${scheduler.data.time}`
                  : "Scheduled checks are off"
                : undefined
            }
          />
          {scheduler.data && scheduler.data.runs.length === 0 ? (
            <p className="px-5 py-6 text-[13px] text-ink-3">The first check runs at the scheduled time, or press Run check now.</p>
          ) : (
            <ul className="divide-y divide-line/70">
              {scheduler.data?.runs.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                  <span className={clsx("size-1.5 shrink-0 rounded-full", r.error || r.failed ? "bg-bad" : "bg-ok")} />
                  <span className="min-w-0 flex-1">
                    <span className="block">{formatDate(r.run_date)}</span>
                    <span className="block text-[12px] text-ink-3">
                      {r.trigger === "manual" ? "Started by hand" : "Scheduled"} · {r.checked} checked
                    </span>
                  </span>
                  <span className="text-right text-[12px]">
                    <span className="block font-medium">{plural(r.sent, "sent", "sent")}</span>
                    {r.failed > 0 && <span className="block text-bad">{r.failed} failed</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-line/70 px-5 py-2.5 text-[12px] text-ink-3">
            Failed emails are retried at the next check, up to 3 times. <Link to="/settings" className="text-brand-700 hover:underline">Email settings</Link>
          </div>
        </Card>
      </div>
      <EmailDialog id={open} onClose={() => setOpen(null)} />
    </>
  );
}
