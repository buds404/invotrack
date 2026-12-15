import { clsx } from "clsx";
import { UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { ClientForm } from "../components/ClientForm";
import { Button, Card, EmptyState, Input, PageHeader, Segmented, Skeleton } from "../components/ui";
import { formatMoney, plural } from "../lib/format";
import { useClients, useCurrency } from "../lib/queries";

const SORTS = [
  { value: "name", label: "Name" },
  { value: "outstanding", label: "Most owed" },
  { value: "overdue", label: "Most overdue" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

export function ClientsPage() {
  const [params, setParams] = useSearchParams();
  const sort = (SORTS.find((s) => s.value === params.get("sort"))?.value ?? "name") as Sort;
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const currency = useCurrency();
  const { data, isLoading } = useClients(q.trim(), sort);

  return (
    <>
      <PageHeader
        title="Clients"
        description="Who you bill, what they owe, and how they pay."
        actions={
          <Button variant="primary" icon={<UserPlus className="size-3.5" />} onClick={() => setAdding(true)}>
            New client
          </Button>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <Segmented
            value={sort}
            onChange={(value) =>
              setParams(value === "name" ? {} : { sort: value }, {
                replace: true,
              })
            }
            options={SORTS.map((s) => ({ value: s.value, label: s.label }))}
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, contact, email…"
            aria-label="Search clients"
            maxLength={100}
            className="w-full sm:w-72"
          />
        </div>
        {isLoading && !data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={<Users className="size-5" />}
            title={q ? "No matching clients" : "No clients yet"}
            action={
              !q && (
                <Button variant="primary" onClick={() => setAdding(true)}>
                  Add a client
                </Button>
              )
            }
          >
            {q
              ? `Nothing matches "${q}".`
              : "Add clients by hand, or import invoices from a CSV and clients are created for you."}
          </EmptyState>
        ) : (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <thead className="label-caps border-b border-line text-left text-ink-3">
                <tr>
                  <th className="py-3 pr-4 pl-5 font-medium">Client</th>
                  <th className="px-5 py-3 font-medium">Invoices</th>
                  <th className="px-5 py-3 text-right font-medium">Outstanding</th>
                  <th className="px-5 py-3 text-right font-medium">Overdue</th>
                  <th className="py-3 pr-5 pl-4 text-right font-medium">Paid to date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data?.items.map((client) => (
                  <tr key={client.id} className="relative hover:bg-subtle">
                    <td className="py-3 pr-4 pl-5">
                      <Link
                        to={`/clients/${client.id}`}
                        className="flex items-center gap-3 after:absolute after:inset-0"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-strong text-[12px] font-semibold text-ink-2">
                          {initials(client.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{client.name}</span>
                          <span className="block truncate text-[12px] text-ink-3">
                            {client.contact_name ? `${client.contact_name} · ` : ""}
                            {client.email}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-ink-2">
                      {plural(client.invoice_count, "invoice")}
                      {client.open_count > 0 && <span className="text-ink-4"> · {client.open_count} open</span>}
                    </td>
                    <td className="tabular px-5 py-3 text-right font-medium">
                      {Number(client.outstanding) ? (
                        formatMoney(client.outstanding, currency)
                      ) : (
                        <span className="text-ink-4">–</span>
                      )}
                    </td>
                    <td
                      className={clsx(
                        "tabular px-5 py-3 text-right",
                        Number(client.overdue_amount) ? "font-medium text-bad" : "text-ink-4",
                      )}
                    >
                      {Number(client.overdue_amount) ? formatMoney(client.overdue_amount, currency) : "–"}
                    </td>
                    <td className="tabular py-3 pr-5 pl-4 text-right text-ink-2">
                      {Number(client.paid_total) ? (
                        formatMoney(client.paid_total, currency)
                      ) : (
                        <span className="text-ink-4">–</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {adding && (
        <ClientForm
          onClose={() => setAdding(false)}
          onSaved={(client) => {
            setAdding(false);
            navigate(`/clients/${client.id}`);
          }}
        />
      )}
    </>
  );
}

export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}
