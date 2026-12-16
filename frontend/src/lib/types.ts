// Mirrors the API's response models (src/invotrack/web/schemas.py).
// Amounts arrive as decimal strings so no precision is lost.

export interface Profile {
  name: string;
  email: string;
  created_at: string;
  last_login_at: string | null;
  other_sessions: number;
  locked: boolean;
}

export interface User {
  id: number;
  name: string;
  email: string;
}

export interface AuthState {
  setup_required: boolean;
  user: User | null;
  csrf_token: string | null;
  version: string;
  /** Only in the public demo: the shared sign-in for the made-up data. */
  demo?: { email: string; password: string } | null;
}

export interface ClientRef {
  id: number;
  name: string;
  email: string;
  /** Set when the latest email to this address failed, so reminders aren't reaching them. */
  email_problem?: string | null;
}

export interface Client extends ClientRef {
  contact_name: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
  invoice_count: number;
  open_count: number;
  outstanding: string;
  overdue_count: number;
  overdue_amount: string;
  paid_total: string;
  /** Average days paid after the due date (negative = early). Null until something is paid. */
  avg_days_late: number | null;
  paid_count: number;
}

export interface ClientInput {
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  notes: string;
}

export type InvoiceStatus = "open" | "paid" | "void";
export type DueState = "upcoming" | "due_soon" | "due_today" | "overdue";
export type StepKind = "before_due" | "due_today" | "overdue_7" | "overdue_14" | "overdue_30";

export interface ReminderInfo {
  kind: StepKind;
  label: string;
  date: string;
}

export interface Invoice {
  id: number;
  number: string;
  client: ClientRef;
  issue_date: string;
  due_date: string;
  amount: string;
  description: string | null;
  status: InvoiceStatus;
  due_state: DueState;
  paid_on: string | null;
  reminders_paused: boolean;
  created_at: string;
  updated_at: string;
  days_overdue: number;
  reminders_sent: number;
  last_reminder_at: string | null;
  next_reminder: ReminderInfo | null;
}

export interface ScheduleStep {
  kind: StepKind;
  label: string;
  tone: string;
  date: string;
  enabled: boolean;
  state: "sent" | "failed" | "sending" | "skipped" | "upcoming" | "due";
  sent_at: string | null;
}

export interface Email {
  id: number;
  invoice_id: number;
  kind: StepKind;
  manual: boolean;
  to_email: string;
  subject: string;
  status: "sending" | "sent" | "failed";
  error: string | null;
  attempts: number;
  created_at: string;
  sent_at: string | null;
  invoice_number: string | null;
  client_name: string | null;
}

export interface EmailDetail extends Email {
  body: string;
}

export interface InvoiceDetail extends Invoice {
  emails: Email[];
  schedule: ScheduleStep[];
}

export interface InvoiceInput {
  number: string;
  client_id: number;
  issue_date: string;
  due_date: string;
  amount: string;
  description: string;
  reminders_paused: boolean;
}

export type InvoiceView = "all" | "open" | "overdue" | "due_soon" | "paid" | "void";

export interface InvoiceList {
  items: Invoice[];
  total: number;
  counts: Record<InvoiceView, number>;
}

export interface EmailList {
  items: Email[];
  total: number;
  counts: { all: number; sent: number; failed: number; sending: number };
}

export interface Template {
  kind: StepKind;
  label: string;
  tone: string;
  offset_days: number;
  subject: string;
  body: string;
  enabled: boolean;
  is_default: boolean;
  updated_at: string;
}

export interface Templates {
  templates: Template[];
  placeholders: Record<string, string>;
}

export interface Preview {
  subject: string;
  body: string;
  sample_invoice: string;
  to_email: string;
}

export interface Run {
  id: number;
  trigger: "schedule" | "manual";
  run_date: string;
  started_at: string;
  finished_at: string | null;
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
  error: string | null;
}

export interface Scheduler {
  enabled: boolean;
  time: string;
  timezone: string;
  next_run_at: string | null;
  runs: Run[];
}

export interface MoneyCount {
  amount: string;
  count: number;
}

export interface Dashboard {
  currency: string;
  today: string;
  outstanding: MoneyCount;
  overdue: MoneyCount;
  due_this_week: MoneyCount;
  collected_30d: MoneyCount;
  aging: { key: string; label: string; amount: string; count: number }[];
  late_clients: number;
  late_payers: {
    client_id: number;
    name: string;
    overdue_amount: string;
    overdue_count: number;
    oldest_days: number;
  }[];
  upcoming: Invoice[];
  recent_emails: Email[];
  months: { month: string; invoiced: string; collected: string }[];
  last_run: Run | null;
  next_run_at: string | null;
}

export interface ImportRow {
  line: number;
  invoice_number: string;
  client_name: string;
  client_email: string;
  due_date: string;
  amount: string;
  status: string;
  new_client: boolean;
  errors: string[];
}

export interface ImportResult {
  dry_run: boolean;
  total: number;
  valid: number;
  invalid: number;
  new_clients: number;
  imported: number;
  rows: ImportRow[];
}

export interface AppSettings {
  business_name: string;
  currency: string;
  timezone: string;
  today: string;
  scheduler_enabled: boolean;
  reminder_time: string;
  smtp_host: string;
  smtp_port: number;
  smtp_security: string;
  smtp_auth: boolean;
  mail_from: string;
  mail_reply_to: string | null;
  mail_is_test_inbox: boolean;
  demo_mode: boolean;
  secure_cookies: boolean;
  version: string;
}
