import { MailWarning } from "lucide-react";
import type { ReactNode } from "react";

import type { ClientRef } from "../lib/types";

/** Shown when the last email to a client's address failed, so reminders aren't reaching them. */
export function EmailProblem({ client, action }: { client: ClientRef; action?: ReactNode }) {
  if (!client.email_problem) return null;
  return (
    <div
      role="alert"
      className="mb-6 flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border border-bad-line bg-bad-bg p-5 sm:items-center"
    >
      <MailWarning className="mt-0.5 size-5 shrink-0 text-bad sm:mt-0" aria-hidden />
      <div className="min-w-0 flex-1 basis-56 text-[13px]">
        <div className="font-semibold text-bad">Reminders aren't reaching {client.name}</div>
        <div className="mt-0.5 text-ink-2">
          The last email to <span className="font-medium break-all">{client.email}</span> failed: {client.email_problem}
          . Check the address, then send the reminder again.
        </div>
      </div>
      {action}
    </div>
  );
}
