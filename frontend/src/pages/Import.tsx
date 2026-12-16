import { clsx } from "clsx";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, RotateCcw, UploadCloud, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";

import { useToast } from "../components/Toast";
import { Badge, Button, Card, CardHeader, PageHeader, Segmented } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { formatMoney, plural } from "../lib/format";
import { useCurrency } from "../lib/queries";
import type { ImportResult } from "../lib/types";
import { useQueryClient } from "@tanstack/react-query";

const MAX_BYTES = 2 * 1024 * 1024;
const COLUMNS = [
  ["invoice_number", "Required", "INV-1001"],
  ["client_name", "Required", "Northwind Studio"],
  ["client_email", "Required", "accounts@northwind.com"],
  ["due_date", "Required", "2026-12-31 or 12/31/2026"],
  ["amount", "Required", "12500.00"],
  ["issue_date", "Optional", "Defaults to today"],
  ["contact_name", "Optional", "Used in the greeting"],
  ["description", "Optional", "What the invoice is for"],
  ["status", "Optional", "open, paid or void"],
  ["paid_on", "Optional", "Date paid, for paid invoices"],
];

async function upload(file: File, dryRun: boolean): Promise<ImportResult> {
  const form = new FormData();
  form.append("file", file, file.name);
  return api<ImportResult>(`/api/import/invoices?dry_run=${dryRun}`, {
    method: "POST",
    body: form,
  });
}

async function downloadTemplate() {
  const response = await fetch("/api/import/template.csv", {
    credentials: "same-origin",
  });
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "invotrack-template.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const currency = useCurrency();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<"all" | "errors">("all");

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError(null);
    setDone(null);
    if (!/\.(csv|txt)$/i.test(chosen.name))
      return setError("Choose a .csv file. In Excel or Google Sheets, use File › Download › CSV.");
    if (chosen.size > MAX_BYTES) return setError("The file is larger than 2 MB. Split it into smaller files.");
    setFile(chosen);
    setBusy(true);
    try {
      const result = await upload(chosen, true);
      setPreview(result);
      setFilter(result.invalid ? "errors" : "all");
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err.message : "The file could not be checked");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const result = await upload(file, false);
      setDone(result);
      setPreview(null);
      await queryClient.invalidateQueries();
      toast(`Imported ${plural(result.imported, "invoice")}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The import failed");
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setFile(null);
    setPreview(null);
    setDone(null);
    setError(null);
    if (input.current) input.current.value = "";
  };

  const rows = preview?.rows.filter((r) => filter === "all" || r.errors.length) ?? [];

  return (
    <>
      <PageHeader
        title="Import invoices"
        description="Bring in invoices from a spreadsheet. Every row is checked first, and nothing is saved until you confirm."
        actions={
          <Button icon={<Download className="size-3.5" />} onClick={() => void downloadTemplate()}>
            Download template
          </Button>
        }
      />

      {done ? (
        <Card className="px-6 py-10 text-center">
          <div className="mx-auto mb-3 flex size-10 items-center justify-center border border-ok-line bg-ok-bg text-ok">
            <CheckCircle2 className="size-5" />
          </div>
          <h2 className="text-[16px] font-semibold">Imported {plural(done.imported, "invoice")}</h2>
          <p className="mt-1 text-[13px] text-ink-3">
            {done.new_clients ? `${plural(done.new_clients, "new client")} created. ` : ""}
            {done.invalid
              ? `${plural(done.invalid, "row")} with problems ${done.invalid === 1 ? "was" : "were"} skipped. `
              : ""}
            Reminders start at the next daily check.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Link to="/invoices">
              <Button variant="primary">View invoices</Button>
            </Link>
            <Button icon={<RotateCcw className="size-3.5" />} onClick={reset}>
              Import another file
            </Button>
          </div>
        </Card>
      ) : preview && file ? (
        <Card>
          <CardHeader
            title={file.name}
            description={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{plural(preview.total, "row")}</span>
                <span className="inline-flex items-center gap-1 text-ok">
                  <CheckCircle2 className="size-3.5" /> {preview.valid} ready
                </span>
                {preview.invalid > 0 && (
                  <span className="inline-flex items-center gap-1 text-bad">
                    <AlertCircle className="size-3.5" /> {preview.invalid} with problems
                  </span>
                )}
                {preview.new_clients > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <UserPlus className="size-3.5" /> {plural(preview.new_clients, "new client")}
                  </span>
                )}
              </span>
            }
            action={
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={reset}>
                  Choose another file
                </Button>
                <Button variant="primary" loading={busy} disabled={preview.valid === 0} onClick={() => void confirm()}>
                  {preview.invalid
                    ? `Import ${preview.valid} valid rows`
                    : `Import ${plural(preview.valid, "invoice")}`}
                </Button>
              </div>
            }
          />
          {preview.invalid > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-bad-bg/40 px-5 py-3 text-[13px]">
              <span className="text-ink-2">
                Rows with problems are skipped. Fix them in your spreadsheet and import them again later.
              </span>
              <Segmented
                value={filter}
                onChange={setFilter}
                options={[
                  {
                    value: "errors",
                    label: "Problems",
                    count: preview.invalid,
                  },
                  { value: "all", label: "All rows", count: preview.total },
                ]}
              />
            </div>
          )}
          <div className="scrollbar-thin max-h-[560px] overflow-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <thead className="label-caps sticky top-0 z-10 border-b border-line bg-surface text-left text-ink-3">
                <tr>
                  <th className="py-3 pr-3 pl-5 font-medium">Line</th>
                  <th className="px-3 py-3 font-medium">Invoice</th>
                  <th className="px-3 py-3 font-medium">Client</th>
                  <th className="px-3 py-3 font-medium">Due</th>
                  <th className="px-3 py-3 text-right font-medium">Amount</th>
                  <th className="py-3 pr-5 pl-3 font-medium">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr key={row.line} className={clsx(row.errors.length && "bg-bad-bg/30")}>
                    <td className="tabular py-3 pr-3 pl-5 text-ink-4">{row.line}</td>
                    <td className="px-3 py-3 font-medium">
                      {row.invoice_number || <span className="text-ink-4">–</span>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{row.client_name || "–"}</span>
                        {row.new_client && <Badge tone="brand">New</Badge>}
                      </div>
                      <div className="truncate text-[12px] text-ink-3">{row.client_email}</div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-ink-2">{row.due_date}</td>
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap">
                      {Number.isFinite(Number(row.amount.replace(/[^0-9.-]/g, ""))) && row.amount
                        ? formatMoney(row.amount.replace(/[^0-9.-]/g, ""), currency)
                        : row.amount}
                    </td>
                    <td className="py-3 pr-5 pl-3">
                      {row.errors.length ? (
                        <ul className="space-y-0.5 text-[13px] text-bad">
                          {row.errors.map((e) => (
                            <li key={e} className="flex gap-1.5">
                              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                              {e}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[13px] text-ok">
                          <CheckCircle2 className="size-3.5" /> Ready
                          {row.status !== "open" && ` · ${row.status}`}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px] [&>*]:min-w-0">
          <Card>
            <label
              htmlFor="csv-file"
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void choose(e.dataTransfer.files[0]);
              }}
              className={clsx(
                "m-5 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors",
                dragging ? "border-brand-400 bg-brand-50" : "border-line-strong hover:border-ink-4 hover:bg-subtle",
              )}
            >
              <div className="mb-3 flex size-11 items-center justify-center rounded-xl bg-fill text-brand-600">
                {busy ? <FileSpreadsheet className="size-5 animate-pulse" /> : <UploadCloud className="size-5" />}
              </div>
              <div className="text-[15px] font-medium">
                {busy ? "Checking your file…" : "Drop a CSV file here, or click to choose"}
              </div>
              <div className="mt-1 text-[13px] text-ink-3">
                Up to 2 MB and 5,000 rows. Excel and Google Sheets can save as CSV.
              </div>
              <input
                ref={input}
                id="csv-file"
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => void choose(e.target.files?.[0])}
              />
            </label>
            {error && (
              <p
                className="mx-5 mb-5 flex items-start gap-2 rounded-lg bg-bad-bg px-4 py-3 text-[13px] text-bad"
                role="alert"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" /> {error}
              </p>
            )}
          </Card>
          <Card>
            <CardHeader
              title="Columns"
              description="Header names are flexible: “Client”, “Customer” and “Company” all work."
            />
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-line">
                {COLUMNS.map(([name, need, example]) => (
                  <tr key={name}>
                    <td className="px-5 py-3">{name}</td>
                    <td className="py-2">
                      <Badge tone={need === "Required" ? "brand" : "muted"}>{need}</Badge>
                    </td>
                    <td className="py-2 pr-5 text-[12px] text-ink-3">{example}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-line px-5 py-3 text-[12px] text-ink-3">
              Clients are matched by email address. New email addresses create new clients.
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
