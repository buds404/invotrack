import { FileSearch, FileText, Plus, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { InvoiceTable } from "../components/InvoiceBits";
import type { SortState } from "../components/InvoiceBits";
import { useNewInvoice } from "../components/Layout";
import { Button, Card, EmptyState, Input, PageHeader, Pagination, Segmented } from "../components/ui";
import { formatMoney } from "../lib/format";
import { useCurrency, useInvoices, useSettings } from "../lib/queries";
import type { InvoiceView } from "../lib/types";

const VIEWS: { value: InvoiceView; label: string; tone?: "bad" }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "overdue", label: "Late", tone: "bad" },
  { value: "due_soon", label: "Due soon" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
];
const PAGE_SIZE = 20;

export function InvoicesPage() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.find((v) => v.value === params.get("view"))?.value ?? "all") as InvoiceView;
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const sort: SortState = {
    sort: params.get("sort") ?? "due_date",
    // Open work reads soonest-first; history (all, paid, void) reads newest-first.
    order: (params.get("order") as "asc" | "desc") ?? (["open", "overdue", "due_soon"].includes(view) ? "asc" : "desc"),
  };
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);

  const currency = useCurrency();
  const today = useSettings().data?.today ?? "";
  const newInvoice = useNewInvoice();
  const { data, isLoading } = useInvoices({
    view,
    q,
    page,
    page_size: PAGE_SIZE,
    ...sort,
  });

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next, { replace: true });
  };

  // Debounced search
  useEffect(() => {
    if (search === q) return;
    const timer = window.setTimeout(() => update({ q: search.trim() || null }), 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const pageTotal = data?.items.reduce((sum, i) => sum + Number(i.amount), 0) ?? 0;
  const noInvoices = data && data.counts.all === 0 && !q;

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Every invoice, where it stands, and when its next reminder goes out."
        actions={
          <>
            <Link to="/import">
              <Button icon={<Upload className="size-3.5" />}>Import CSV</Button>
            </Link>
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <Segmented
            value={view}
            onChange={(value) =>
              update({
                view: value === "all" ? null : value,
                sort: null,
                order: null,
              })
            }
            options={VIEWS.map((v) => ({ ...v, count: data?.counts[v.value] }))}
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search number, client, email…"
            aria-label="Search invoices"
            maxLength={100}
            className="w-full sm:w-72"
          />
        </div>
        {noInvoices ? (
          <EmptyState
            icon={<FileText className="size-5" />}
            title="No invoices yet"
            action={
              <div className="flex gap-2">
                <Button variant="primary" icon={<Plus className="size-3.5" />} onClick={() => newInvoice()}>
                  New invoice
                </Button>
                <Link to="/import">
                  <Button>Import a CSV</Button>
                </Link>
              </div>
            }
          >
            Create one by hand or bring in a spreadsheet of existing invoices.
          </EmptyState>
        ) : (
          <>
            <InvoiceTable
              invoices={data?.items}
              currency={currency}
              today={today}
              loading={isLoading}
              sort={sort}
              onSort={(s) => update({ sort: s.sort, order: s.order })}
              empty={
                <EmptyState icon={<FileSearch className="size-5" />} title="No matching invoices">
                  {q ? `Nothing matches "${q}" in this view.` : "There are no invoices in this view."}
                </EmptyState>
              }
            />
            {data && data.total > 0 && (
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={data.total}
                onPage={(p) => update({ page: String(p) })}
              />
            )}
            {data && data.items.length > 1 && (
              <div className="tabular border-t border-line px-5 py-2 text-right text-[12px] text-ink-3">
                Total on this page <span className="font-medium text-ink-2">{formatMoney(pageTotal, currency)}</span>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}
