import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useState } from "react";

import { ApiError, get } from "../lib/api";
import { addDays, formatDate } from "../lib/format";
import { useClients, useSaveInvoice, useSettings } from "../lib/queries";
import type { InvoiceDetail, InvoiceInput, InvoiceList } from "../lib/types";
import { ClientForm } from "./ClientForm";
import { useToast } from "./Toast";
import { Button, Dialog, Field, Input, Select, Switch, Textarea } from "./ui";

const TERMS = [7, 15, 30, 45];
const CURRENCY_SYMBOL: Record<string, string> = {
  PHP: "₱",
  USD: "$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  AUD: "A$",
};

/** "INV-2026-1065" -> "INV-2026-1066", keeping zero padding. */
export function nextNumber(last: string | undefined): string {
  if (!last) return "INV-1001";
  const match = last.match(/^(.*?)(\d+)(\D*)$/);
  if (!match) return "";
  const [, prefix, digits, suffix] = match;
  const next = String(Number(digits) + 1).padStart(digits!.length, "0");
  return `${prefix}${next}${suffix}`;
}

export function InvoiceForm({
  invoice,
  clientId,
  onClose,
  onSaved,
}: {
  invoice?: InvoiceDetail;
  clientId?: number;
  onClose: () => void;
  onSaved: (invoice: InvoiceDetail) => void;
}) {
  const toast = useToast();
  const settings = useSettings();
  const clients = useClients();
  const save = useSaveInvoice();
  const today = settings.data?.today ?? new Date().toISOString().slice(0, 10);
  const [addingClient, setAddingClient] = useState(false);

  const latest = useQuery({
    queryKey: ["invoices", "latest-number"],
    queryFn: () => get<InvoiceList>("/api/invoices?sort=number&order=desc&page_size=1"),
    enabled: !invoice,
  });

  const [values, setValues] = useState<InvoiceInput>(() => ({
    number: invoice?.number ?? "",
    client_id: invoice?.client.id ?? clientId ?? 0,
    issue_date: invoice?.issue_date ?? today,
    due_date: invoice?.due_date ?? addDays(today, 30),
    amount: invoice?.amount ?? "",
    description: invoice?.description ?? "",
    reminders_paused: invoice?.reminders_paused ?? false,
  }));
  const suggested = invoice ? "" : nextNumber(latest.data?.items[0]?.number);
  const errors = save.error instanceof ApiError ? save.error.errors : {};
  const symbol = CURRENCY_SYMBOL[settings.data?.currency ?? "PHP"] ?? settings.data?.currency;

  const set = <K extends keyof InvoiceInput>(key: K, value: InvoiceInput[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const submit = () => {
    const body = {
      ...values,
      number: values.number.trim() || suggested,
      amount: values.amount.replace(/,/g, ""),
    };
    save.mutate(
      { id: invoice?.id, body },
      {
        onSuccess: (saved) => {
          toast(invoice ? "Invoice updated" : `Invoice ${saved.number} created`);
          onSaved(saved);
        },
      },
    );
  };

  if (addingClient) {
    return (
      <ClientForm
        onClose={() => setAddingClient(false)}
        onSaved={(client) => {
          set("client_id", client.id);
          setAddingClient(false);
        }}
      />
    );
  }

  const noClients = clients.data && clients.data.items.length === 0;

  return (
    <Dialog
      open
      onClose={onClose}
      title={invoice ? `Edit invoice ${invoice.number}` : "New invoice"}
      description={
        invoice
          ? "Changing the due date starts a fresh reminder schedule."
          : "Reminders start automatically from the due date."
      }
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="invoice-form" loading={save.isPending}>
            {invoice ? "Save changes" : "Create invoice"}
          </Button>
        </>
      }
    >
      <form
        id="invoice-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label="Client" htmlFor="i-client" error={errors.client_id} className="sm:col-span-2">
          {noClients ? (
            <div className="flex items-center justify-between rounded-md border border-dashed border-line-strong px-3 py-3 text-[13px] text-ink-3">
              Add your first client to create an invoice.
              <Button size="sm" icon={<UserPlus className="size-3.5" />} onClick={() => setAddingClient(true)}>
                New client
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Select
                id="i-client"
                className="min-w-0 flex-1"
                value={values.client_id || ""}
                onChange={(e) => set("client_id", Number(e.target.value))}
                required
                autoFocus={!invoice}
              >
                <option value="" disabled>
                  Choose a client…
                </option>
                {clients.data?.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.email}
                  </option>
                ))}
              </Select>
              <Button
                icon={<UserPlus className="size-3.5" />}
                onClick={() => setAddingClient(true)}
                aria-label="New client"
              >
                New
              </Button>
            </div>
          )}
        </Field>

        <Field label="Invoice number" htmlFor="i-number" error={errors.number}>
          <Input
            id="i-number"
            value={values.number}
            placeholder={suggested || "INV-1001"}
            onChange={(e) => set("number", e.target.value)}
            maxLength={60}
            invalid={!!errors.number}
          />
        </Field>
        <Field label="Amount" htmlFor="i-amount" error={errors.amount}>
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-ink-3">
              {symbol}
            </span>
            <Input
              id="i-amount"
              inputMode="decimal"
              value={values.amount}
              onChange={(e) => set("amount", e.target.value.replace(/[^0-9.,]/g, ""))}
              placeholder="0.00"
              required
              invalid={!!errors.amount}
              className="tabular pl-7 text-right"
            />
          </div>
        </Field>

        <Field label="Issue date" htmlFor="i-issue" error={errors.issue_date}>
          <Input
            id="i-issue"
            type="date"
            value={values.issue_date}
            onChange={(e) => set("issue_date", e.target.value)}
            required
          />
        </Field>
        <Field
          label="Due date"
          htmlFor="i-due"
          error={errors.due_date}
          hint={values.due_date ? `First reminder ${formatDate(addDays(values.due_date, -3))}` : undefined}
        >
          <Input
            id="i-due"
            type="date"
            value={values.due_date}
            min={values.issue_date}
            onChange={(e) => set("due_date", e.target.value)}
            required
            invalid={!!errors.due_date}
          />
        </Field>
        <div className="-mt-2 flex flex-wrap items-center gap-1.5 sm:col-span-2">
          <span className="mr-1 text-[13px] text-ink-3">Terms</span>
          {TERMS.map((days) => {
            const due = addDays(values.issue_date, days);
            return (
              <button
                key={days}
                type="button"
                onClick={() => set("due_date", due)}
                className={
                  "h-7 rounded-lg border px-2.5 text-[13px] font-medium transition-colors " +
                  (values.due_date === due
                    ? "border-ink bg-ink text-white"
                    : "border-line-strong bg-surface text-ink-2 hover:border-ink-4 hover:text-ink")
                }
              >
                Net {days}
              </button>
            );
          })}
        </div>

        <Field label="Description" htmlFor="i-desc" optional error={errors.description} className="sm:col-span-2">
          <Textarea
            id="i-desc"
            rows={2}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            maxLength={2000}
            placeholder="What the invoice is for"
          />
        </Field>

        <div className="flex items-center justify-between gap-4 rounded-lg bg-subtle px-4 py-3 sm:col-span-2">
          <div>
            <div className="text-[13px] font-medium">Automatic reminders</div>
            <div className="text-[12px] text-ink-3">
              {values.reminders_paused
                ? "Paused for this invoice"
                : "3 days before, on the due date, then 7, 14 and 30 days late"}
            </div>
          </div>
          <Switch
            label="Automatic reminders"
            checked={!values.reminders_paused}
            onChange={(on) => set("reminders_paused", !on)}
          />
        </div>

        {save.error && !Object.keys(errors).length && (
          <p className="text-[13px] text-bad sm:col-span-2" role="alert">
            {save.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}
