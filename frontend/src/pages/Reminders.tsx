import { clsx } from "clsx";
import { CalendarClock, RotateCcw, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useToast } from "../components/Toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Switch,
  Textarea,
} from "../components/ui";
import { ApiError } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { usePreview, useResetTemplate, useSaveTemplate, useScheduler, useSettings, useTemplates } from "../lib/queries";
import type { StepKind, Template } from "../lib/types";

function offsetText(days: number): string {
  if (days === 0) return "On the due date";
  return days < 0 ? `${-days} days before` : `${days} days after`;
}

function useDebounced<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function Editor({ template, placeholders }: { template: Template; placeholders: Record<string, string> }) {
  const toast = useToast();
  const save = useSaveTemplate();
  const reset = useResetTemplate();
  const settings = useSettings();
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.body);
  const [enabled, setEnabled] = useState(template.enabled);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const lastFocused = useRef<"subject" | "body">("body");
  const subjectRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSubject(template.subject);
    setBody(template.body);
    setEnabled(template.enabled);
    // Only when the saved version changes, so a background refresh never wipes unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template.updated_at]);

  const preview = usePreview(template.kind, useDebounced(subject), useDebounced(body));
  const dirty = subject !== template.subject || body !== template.body || enabled !== template.enabled;
  const errors = save.error instanceof ApiError ? save.error.errors : {};

  const insert = (name: string) => {
    const token = `{{ ${name} }}`;
    const el = lastFocused.current === "subject" ? subjectRef.current : bodyRef.current;
    const value = lastFocused.current === "subject" ? subject : body;
    const setter = lastFocused.current === "subject" ? setSubject : setBody;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    setter(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader
          title={template.label}
          description={`${template.tone} tone · ${offsetText(template.offset_days)}`}
          action={
            <label className="flex items-center gap-2 text-[13px] text-ink-2">
              {enabled ? "On" : "Off"}
              <Switch label="Send this reminder" checked={enabled} onChange={setEnabled} />
            </label>
          }
        />
        <form
          className="space-y-4 px-5 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(
              { kind: template.kind, body: { subject, body, enabled } },
              { onSuccess: () => toast(`${template.label} email saved`) },
            );
          }}
        >
          <Field label="Subject" htmlFor="t-subject" error={errors.subject}>
            <Input
              id="t-subject"
              ref={subjectRef}
              value={subject}
              maxLength={200}
              onFocus={() => (lastFocused.current = "subject")}
              onChange={(e) => setSubject(e.target.value)}
              invalid={!!errors.subject}
            />
          </Field>
          <Field label="Message" htmlFor="t-body" error={errors.body}>
            <Textarea
              id="t-body"
              ref={bodyRef}
              rows={13}
              value={body}
              maxLength={10000}
              onFocus={() => (lastFocused.current = "body")}
              onChange={(e) => setBody(e.target.value)}
              invalid={!!errors.body}
              className="leading-[1.6]"
            />
          </Field>
          <div>
            <div className="mb-2 text-[13px] text-ink-3">Insert a placeholder at the cursor</div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(placeholders).map(([name, help]) => (
                <button
                  key={name}
                  type="button"
                  title={help}
                  onClick={() => insert(name)}
                  className="h-7 rounded-md border border-line-strong bg-surface px-2.5 text-[12px] font-medium text-ink-2 hover:border-ink-4 hover:text-ink"
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
            <Button
              variant="ghost"
              icon={<RotateCcw className="size-3.5" />}
              disabled={template.is_default && !dirty}
              loading={reset.isPending}
              onClick={() =>
                reset.mutate(template.kind, {
                  onSuccess: (t) => {
                    setSubject(t.subject);
                    setBody(t.body);
                    toast("Restored the original wording");
                  },
                })
              }
            >
              Restore original
            </Button>
            <div className="flex items-center gap-3">
              {dirty && <span className="text-[12px] text-ink-3">Unsaved changes</span>}
              <Button
                variant="primary"
                type="submit"
                icon={<Save className="size-3.5" />}
                disabled={!dirty}
                loading={save.isPending}
              >
                Save
              </Button>
            </div>
          </div>
        </form>
      </Card>

      <Card className="flex flex-col">
        <CardHeader
          title="Preview"
          description={
            preview.data
              ? `Filled in with invoice ${preview.data.sample_invoice}, as it would read on the day it's sent`
              : "Loading…"
          }
        />
        <div className="flex-1 p-5">
          <div className="overflow-hidden rounded-lg border border-line">
            <div className="space-y-1 border-b border-line bg-subtle px-5 py-3 text-[13px]">
              <div>
                <span className="inline-block w-14 text-ink-4">From</span>
                <span className="text-ink-2">{settings.data?.mail_from}</span>
              </div>
              <div>
                <span className="inline-block w-14 text-ink-4">To</span>
                <span className="text-ink-2">{preview.data?.to_email}</span>
              </div>
              <div className="pt-1 text-[14px] font-semibold text-ink">
                {preview.data?.subject || <Skeleton className="h-4 w-2/3" />}
              </div>
            </div>
            <div
              className={clsx(
                "bg-surface px-5 py-4 text-[14px] leading-6 whitespace-pre-wrap text-ink-2",
                preview.isFetching && "opacity-70",
              )}
            >
              {preview.data ? (
                preview.data.body
              ) : (
                <div className="space-y-2">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                  <Skeleton className="h-4 w-4/6" />
                </div>
              )}
            </div>
          </div>
          {!enabled && (
            <p className="mt-3 text-[13px] text-ink-3">
              This step is off. Invoices skip it and move on to the next step.
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}

export function RemindersPage() {
  const { data } = useTemplates();
  const scheduler = useScheduler();
  const [selected, setSelected] = useState<StepKind>("before_due");
  const template = data?.templates.find((t) => t.kind === selected);
  const s = scheduler.data;

  return (
    <>
      <PageHeader
        title="Reminder emails"
        description="Five steps, each a little firmer than the last. Edit the wording, or turn a step off."
      />
      {s && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-5 py-4">
          <div className="flex size-9 items-center justify-center rounded-lg bg-accent-bg text-accent-ink">
            <CalendarClock className="size-4" />
          </div>
          <div className="min-w-0 flex-1 text-[13px]">
            <div className="font-medium">
              {s.enabled ? `Checked every day at ${s.time} (${s.timezone})` : "The daily check is turned off"}
            </div>
            <div className="text-ink-3">
              {s.enabled && s.next_run_at ? `Next check ${formatDateTime(s.next_run_at)}. ` : ""}
              Each step is sent once per invoice. Paid and void invoices never get reminders.
            </div>
          </div>
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {data
          ? data.templates.map((t, i) => (
              <button
                key={t.kind}
                type="button"
                onClick={() => setSelected(t.kind)}
                aria-pressed={selected === t.kind}
                className={clsx(
                  "relative rounded-xl border bg-surface px-5 py-4 text-left transition-colors",
                  selected === t.kind
                    ? "border-accent shadow-[inset_0_0_0_1px_var(--color-accent)]"
                    : "border-line hover:border-line-strong",
                )}
              >
                <div className="label-caps flex items-center justify-between text-ink-4">
                  <span className={clsx(selected === t.kind && "text-accent-ink")}>Step {i + 1}</span>
                  {!t.enabled ? (
                    <Badge tone="muted">Off</Badge>
                  ) : !t.is_default ? (
                    <Badge tone="brand">Edited</Badge>
                  ) : null}
                </div>
                <div
                  className={clsx(
                    "mt-3 text-[17px] leading-6 font-semibold tracking-[-0.03em]",
                    !t.enabled && "text-ink-3",
                  )}
                >
                  {offsetText(t.offset_days)}
                </div>
                <div className="text-[13px] text-ink-3">{t.tone}</div>
              </button>
            ))
          : Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[96px]" />)}
      </div>

      {template && data && <Editor key={template.kind} template={template} placeholders={data.placeholders} />}
    </>
  );
}
