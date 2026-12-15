import { Link } from "react-router";

import { formatDateTime } from "../lib/format";
import { useEmail } from "../lib/queries";
import { STEP_SHORT } from "../lib/status";
import { Badge, Dialog, Skeleton } from "./ui";

export function EmailDialog({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data } = useEmail(id);
  return (
    <Dialog open={id !== null} onClose={onClose} title={data?.subject ?? "Email"} width="max-w-2xl">
      {!data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div>
          <dl className="mb-4 grid grid-cols-[72px_1fr] gap-y-1 text-[13px]">
            <dt className="text-ink-3">To</dt>
            <dd>{data.to_email}</dd>
            <dt className="text-ink-3">Invoice</dt>
            <dd>
              <Link to={`/invoices/${data.invoice_id}`} onClick={onClose} className="font-mono text-[12.5px] hover:underline">
                {data.invoice_number}
              </Link>{" "}
              · {data.client_name}
            </dd>
            <dt className="text-ink-3">Step</dt>
            <dd>
              {STEP_SHORT[data.kind]}
              {data.manual && " (sent by hand)"}
            </dd>
            <dt className="text-ink-3">Status</dt>
            <dd className="flex items-center gap-2">
              {data.status === "sent" ? (
                <Badge tone="ok">Sent</Badge>
              ) : data.status === "failed" ? (
                <Badge tone="bad">Failed</Badge>
              ) : (
                <Badge tone="soon">Not confirmed</Badge>
              )}
              <span className="text-ink-3">
                {formatDateTime(data.sent_at ?? data.created_at)}
                {data.attempts > 1 && ` · ${data.attempts} attempts`}
              </span>
            </dd>
            {data.error && (
              <>
                <dt className="text-ink-3">Error</dt>
                <dd className="text-bad">{data.error}</dd>
              </>
            )}
          </dl>
          <pre className="scrollbar-thin max-h-[50vh] overflow-auto rounded-lg bg-subtle p-4 font-sans text-[13px] leading-6 whitespace-pre-wrap text-ink-2 ring-1 ring-line">
            {data.body}
          </pre>
        </div>
      )}
    </Dialog>
  );
}
