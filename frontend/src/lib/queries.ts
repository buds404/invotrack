import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { get, query, send } from "./api";
import type {
  AppSettings,
  Client,
  ClientInput,
  Dashboard,
  Email,
  EmailDetail,
  EmailList,
  InvoiceDetail,
  InvoiceInput,
  InvoiceList,
  InvoiceView,
  Preview,
  Run,
  Scheduler,
  StepKind,
  Template,
  Templates,
} from "./types";

export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: () => get<AppSettings>("/api/settings"), staleTime: 60_000 });
}

/** The business currency; "PHP" until settings have loaded. */
export function useCurrency(): string {
  return useSettings().data?.currency ?? "PHP";
}

export function useDashboard() {
  return useQuery({
    queryKey: ["dashboard"],
    queryFn: () => get<Dashboard>("/api/dashboard"),
    refetchInterval: 60_000,
  });
}

export interface InvoiceFilters {
  view?: InvoiceView;
  q?: string;
  client_id?: number;
  sort?: string;
  order?: "asc" | "desc";
  page?: number;
  page_size?: number;
}

export function useInvoices(filters: InvoiceFilters) {
  return useQuery({
    queryKey: ["invoices", filters],
    queryFn: () => get<InvoiceList>(`/api/invoices${query({ ...filters })}`),
    placeholderData: keepPreviousData,
  });
}

export function useInvoice(id: number) {
  return useQuery({
    queryKey: ["invoice", id],
    queryFn: () => get<InvoiceDetail>(`/api/invoices/${id}`),
    enabled: Number.isFinite(id),
  });
}

export function useClients(q = "", sort = "name") {
  return useQuery({
    queryKey: ["clients", q, sort],
    queryFn: () => get<{ items: Client[]; total: number }>(`/api/clients${query({ q, sort })}`),
    placeholderData: keepPreviousData,
  });
}

export function useClient(id: number) {
  return useQuery({
    queryKey: ["client", id],
    queryFn: () => get<Client>(`/api/clients/${id}`),
    enabled: Number.isFinite(id),
  });
}

export function useTemplates() {
  return useQuery({ queryKey: ["templates"], queryFn: () => get<Templates>("/api/reminders/templates") });
}

export function useScheduler() {
  return useQuery({ queryKey: ["scheduler"], queryFn: () => get<Scheduler>("/api/reminders/runs") });
}

export function useEmails(filters: { status?: string; q?: string; page?: number; page_size?: number }) {
  return useQuery({
    queryKey: ["emails", filters],
    queryFn: () => get<EmailList>(`/api/emails${query({ ...filters })}`),
    placeholderData: keepPreviousData,
  });
}

export function useEmail(id: number | null) {
  return useQuery({
    queryKey: ["email", id],
    queryFn: () => get<EmailDetail>(`/api/emails/${id}`),
    enabled: id !== null,
  });
}

// ---------------------------------------------------------------- mutations

/** Everything that shows invoice or client numbers. */
function useRefreshAll() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ["dashboard", "invoices", "invoice", "clients", "client", "emails", "scheduler"].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

export function useSaveInvoice() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: InvoiceInput }) =>
      id ? send<InvoiceDetail>("PUT", `/api/invoices/${id}`, body) : send<InvoiceDetail>("POST", "/api/invoices", body),
    onSuccess: refresh,
  });
}

export function useInvoiceAction() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, action, paid_on }: { id: number; action: "pay" | "void" | "reopen"; paid_on?: string }) =>
      send<InvoiceDetail>("POST", `/api/invoices/${id}/${action}`, action === "pay" ? { paid_on: paid_on || null } : undefined),
    onSuccess: refresh,
  });
}

export function useDeleteInvoice() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: number) => send<void>("DELETE", `/api/invoices/${id}`),
    onSuccess: refresh,
  });
}

export function useRemindNow() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, kind }: { id: number; kind?: StepKind }) =>
      send<Email>("POST", `/api/invoices/${id}/remind`, { kind: kind ?? null }),
    onSuccess: refresh,
  });
}

export function useSaveClient() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: ClientInput }) =>
      id ? send<Client>("PUT", `/api/clients/${id}`, body) : send<Client>("POST", "/api/clients", body),
    onSuccess: refresh,
  });
}

export function useDeleteClient() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: number) => send<void>("DELETE", `/api/clients/${id}`),
    onSuccess: refresh,
  });
}

export function useSaveTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, body }: { kind: StepKind; body: { subject: string; body: string; enabled: boolean } }) =>
      send<Template>("PUT", `/api/reminders/templates/${kind}`, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["templates"] });
      void client.invalidateQueries({ queryKey: ["invoice"] });
    },
  });
}

export function useResetTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (kind: StepKind) => send<Template>("POST", `/api/reminders/templates/${kind}/reset`),
    onSuccess: () => client.invalidateQueries({ queryKey: ["templates"] }),
  });
}

export function usePreview(kind: StepKind, subject: string, body: string) {
  return useQuery({
    queryKey: ["preview", kind, subject, body],
    queryFn: () => send<Preview>("POST", `/api/reminders/templates/${kind}/preview`, { subject, body }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useRunNow() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: () => send<Run>("POST", "/api/reminders/run"),
    onSuccess: refresh,
  });
}

export function useTestEmail() {
  return useMutation({
    mutationFn: (to?: string) => send<{ detail: string }>("POST", "/api/settings/test-email", { to: to || null }),
  });
}
