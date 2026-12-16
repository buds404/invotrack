import { clsx } from "clsx";
import { ArrowLeft, FilePlus2, FileText, Mail, Pencil, Phone, Trash2, UserX } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { ClientForm } from "../components/ClientForm";
import { EmailProblem } from "../components/EmailProblem";
import { InvoiceTable } from "../components/InvoiceBits";
import { useNewInvoice } from "../components/Layout";
import { useToast } from "../components/Toast";
import { Button, Card, CardHeader, ConfirmDialog, EmptyState, Skeleton } from "../components/ui";
import { formatDate, formatMoney, plural } from "../lib/format";
import { useClient, useCurrency, useDeleteClient, useInvoices, useSettings } from "../lib/queries";
import { paymentHabit } from "../lib/status";
import { initials } from "./Clients";

function Stat({
  label,
  value,
  tone,
  sub,
}: {
  label: string;
  value: string;
  tone?: "bad" | "ok" | "neutral" | "muted";
  sub?: string;
}) {
  const late = tone === "bad" && /[1-9]/.test(value);
  return (
    <div className="p-5">
      <div className="label-caps text-ink-3">{label}</div>
      <div
        className={clsx(
          "tabular mt-3 text-[20px] leading-7 font-semibold tracking-[-0.03em] sm:text-[26px] sm:leading-8",
          late && "text-bad",
          tone === "ok" && "text-ok",
          tone === "muted" && "text-ink-4",
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-1 text-[12px] text-ink-3">{sub}</div>}
    </div>
  );
}

export function ClientPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();
  const currency = useCurrency();
  const today = useSettings().data?.today ?? "";
  const newInvoice = useNewInvoice();
  const { data: client, isLoading } = useClient(id);
  const invoices = useInvoices({
    client_id: id,
    sort: "due_date",
    order: "desc",
    page_size: 100,
  });
  const remove = useDeleteClient();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (!client) {
    return (
      <Card>
        <EmptyState
          icon={<UserX className="size-5" />}
          title="Client not found"
          action={<Button onClick={() => navigate("/clients")}>Back to clients</Button>}
        />
      </Card>
    );
  }

  const habit = paymentHabit(client.avg_days_late);

  return (
    <>
      <Link
        to="/clients"
        className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-ink-3 hover:text-ink"
      >
        <ArrowLeft className="size-3.5" /> Clients
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-end">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-ink text-[16px] font-semibold text-white">
            {initials(client.name)}
          </span>
          <div>
            <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.03em]">{client.name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-ink-3">
              {client.contact_name && <span>{client.contact_name}</span>}
              <span className="inline-flex items-center gap-1">
                <Mail className="size-3.5" /> {client.email}
              </span>
              {client.phone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="size-3.5" /> {client.phone}
                </span>
              )}
              <span>Client since {formatDate(client.created_at.slice(0, 10))}</span>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button variant="primary" icon={<FilePlus2 className="size-3.5" />} onClick={() => newInvoice(client.id)}>
            New invoice
          </Button>
        </div>
      </div>

      <EmailProblem
        client={client}
        action={
          <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>
            Fix the address
          </Button>
        }
      />

      <Card className="mb-6 grid grid-cols-2 sm:grid-cols-4 [&>*]:border-line [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(odd)]:border-r sm:[&>*]:border-b-0 sm:[&>*:not(:last-child)]:border-r">
        <Stat label="Outstanding" value={formatMoney(client.outstanding, currency, { cents: false })} />
        <Stat label="Late" value={formatMoney(client.overdue_amount, currency, { cents: false })} tone="bad" />
        <Stat label="Paid to date" value={formatMoney(client.paid_total, currency, { cents: false })} />
        <Stat
          label="Usually pays"
          value={habit.label}
          tone={habit.tone}
          sub={client.paid_count ? `Average of ${plural(client.paid_count, "paid invoice")}` : undefined}
        />
      </Card>

      <Card>
        <CardHeader title="Invoices" />
        <InvoiceTable
          invoices={invoices.data?.items}
          loading={invoices.isLoading}
          currency={currency}
          today={today}
          hideClient
          empty={
            <EmptyState icon={<FileText className="size-5" />} title="No invoices yet">
              Invoices for {client.name} will appear here.
            </EmptyState>
          }
        />
      </Card>

      {client.notes && (
        <Card className="mt-6">
          <CardHeader title="Notes" />
          <p className="px-5 py-4 text-[13px] whitespace-pre-wrap text-ink-2">{client.notes}</p>
        </Card>
      )}

      <div className="mt-6">
        <Button
          variant="ghost"
          size="sm"
          className="text-bad! hover:bg-bad-bg!"
          icon={<Trash2 className="size-3.5" />}
          onClick={() => setDeleting(true)}
        >
          Delete client
        </Button>
      </div>

      {editing && <ClientForm client={client} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      <ConfirmDialog
        open={deleting}
        danger
        title={`Delete ${client.name}?`}
        description={
          client.invoice_count
            ? `This client has ${client.invoice_count} invoices, so it can't be deleted. Delete or void the invoices first.`
            : "This permanently removes the client. This can't be undone."
        }
        confirmLabel="Delete client"
        loading={remove.isPending}
        onClose={() => setDeleting(false)}
        onConfirm={() =>
          remove.mutate(client.id, {
            onSuccess: () => {
              toast(`${client.name} deleted`);
              navigate("/clients", { replace: true });
            },
            onError: (e) => {
              setDeleting(false);
              toast(e.message, "bad");
            },
          })
        }
      />
    </>
  );
}
