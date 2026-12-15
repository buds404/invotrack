import { clsx } from "clsx";
import {
  BellRing,
  FileText,
  FileUp,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  Search,
  Send,
  Settings,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";

import { useAuth } from "../lib/auth";
import { formatDateTime } from "../lib/format";
import { useDashboard, useSettings } from "../lib/queries";
import { InvoiceForm } from "./InvoiceForm";
import { Button, Kbd } from "./ui";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  end?: boolean;
}

const NewInvoiceContext = createContext<(clientId?: number) => void>(() => undefined);

/** Opens the "New invoice" dialog from anywhere. */
export function useNewInvoice() {
  return useContext(NewInvoiceContext);
}

export function Logo({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-brand-700" />
        <path
          d="M10 7.5h12a1 1 0 0 1 1 1V25l-2.5-1.6L18 25l-2-1.6-2 1.6-2.5-1.6L9 25V8.5a1 1 0 0 1 1-1Z"
          fill="#fff"
        />
        <path d="M12.5 12h7M12.5 15.5h4.5" className="stroke-brand-300" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="20.5" cy="19.5" r="4.25" fill="#f2b441" className="stroke-brand-700" strokeWidth="1.5" />
        <path d="M20.5 17.6v2.1l1.3.8" fill="none" className="stroke-brand-700" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      <div className="leading-tight">
        <div className="text-[14px] font-semibold tracking-[-0.01em]">InvoTrack</div>
        {subtitle && <div className="text-[11px] text-ink-4">Invoices &amp; reminders</div>}
      </div>
    </div>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const dashboard = useDashboard();
  const settings = useSettings();
  const { user, version, signOut } = useAuth();
  const overdue = dashboard.data?.overdue.count ?? 0;

  const primary: NavItem[] = [
    { to: "/", label: "Dashboard", icon: LayoutGrid, end: true },
    { to: "/invoices", label: "Invoices", icon: FileText, count: overdue },
    { to: "/clients", label: "Clients", icon: Users },
    { to: "/import", label: "Import CSV", icon: FileUp },
  ];
  const reminders: NavItem[] = [
    { to: "/reminders", label: "Reminder emails", icon: BellRing },
    { to: "/activity", label: "Email activity", icon: Send },
  ];

  const s = settings.data;
  const next = dashboard.data?.next_run_at;

  return (
    <nav className="flex h-full flex-col px-3 py-4" aria-label="Main">
      <div className="px-2 pb-5">
        <Logo />
      </div>
      <ul className="space-y-0.5">
        {primary.map((item) => (
          <NavRow key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </ul>
      <div className="mt-5 mb-1.5 px-2 text-[11px] font-medium tracking-wide text-ink-4 uppercase">Reminders</div>
      <ul className="space-y-0.5">
        {reminders.map((item) => (
          <NavRow key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </ul>
      <div className="mt-auto space-y-3">
        <ul>
          <NavRow item={{ to: "/settings", label: "Settings", icon: Settings }} onNavigate={onNavigate} />
        </ul>
        {s && (
          <div className="mx-2 rounded-lg border border-line bg-surface/60 px-3 py-2.5 text-[12px]">
            <div className="flex items-center gap-1.5 font-medium text-ink-2">
              <span className={clsx("size-1.5 rounded-full", s.mail_is_test_inbox ? "bg-soon" : "bg-ok")} />
              {s.mail_is_test_inbox ? "Test inbox (Mailpit)" : "Live email"}
            </div>
            <div className="mt-0.5 text-ink-4">
              {s.mail_is_test_inbox ? "Emails don't reach clients yet" : `Sending through ${s.smtp_host}`}
            </div>
            {s.scheduler_enabled && next && (
              <div className="mt-1.5 border-t border-line/70 pt-1.5 text-ink-3">Next check {formatDateTime(next)}</div>
            )}
          </div>
        )}
        <div className="flex items-center gap-2 px-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[12px] font-semibold text-brand-800">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[13px] font-medium">{user.name}</div>
            <div className="truncate text-[11px] text-ink-4">Version {version}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded p-1.5 text-ink-3 hover:bg-black/5 hover:text-ink"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </nav>
  );
}

function NavRow({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <li>
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        className={({ isActive }) =>
          clsx(
            "group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-colors",
            isActive ? "bg-surface text-ink shadow-card" : "text-ink-2 hover:bg-black/[0.04] hover:text-ink",
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon
              className={clsx("size-4", isActive ? "text-brand-700" : "text-ink-3 group-hover:text-ink-2")}
              strokeWidth={1.75}
            />
            <span className="flex-1">{item.label}</span>
            {item.count ? (
              <span
                className="tabular rounded-full bg-bad-bg px-1.5 text-[11px] leading-[18px] font-semibold text-bad ring-1 ring-bad-line ring-inset"
                title={`${item.count} overdue`}
              >
                {item.count}
              </span>
            ) : null}
          </>
        )}
      </NavLink>
    </li>
  );
}

function GlobalSearch() {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) && !target.isContentEditable) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      role="search"
      className="relative w-full max-w-md"
      onSubmit={(event) => {
        event.preventDefault();
        navigate(`/invoices?q=${encodeURIComponent(value.trim())}`);
        input.current?.blur();
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-4" />
      <input
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search invoices, clients, emails…"
        aria-label="Search invoices"
        maxLength={100}
        className="h-8 w-full rounded-md bg-black/[0.035] pr-9 pl-8 text-[13px] placeholder:text-ink-4 focus:bg-surface focus:shadow-[0_0_0_1px_var(--color-brand-500),0_0_0_3px_var(--color-brand-100)] focus:outline-none"
      />
      <Kbd className="absolute top-1/2 right-2 -translate-y-1/2">/</Kbd>
    </form>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const [newInvoice, setNewInvoice] = useState<{ clientId?: number } | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <NewInvoiceContext.Provider value={(clientId) => setNewInvoice({ clientId })}>
      <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
        <aside className="sticky top-0 hidden h-screen border-r border-line bg-canvas lg:block">
          <SideNav />
        </aside>

        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-ink/20" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-64 animate-fade-in bg-canvas shadow-pop">
              <button
                className="absolute top-4 right-3 rounded p-1 text-ink-3 hover:bg-black/5"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
              >
                <X className="size-4" />
              </button>
              <SideNav onNavigate={() => setOpen(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-canvas/85 px-4 backdrop-blur lg:px-8">
            <button
              className="rounded p-1.5 text-ink-2 hover:bg-black/5 lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="size-5" />
            </button>
            <GlobalSearch />
            <div className="ml-auto">
              <Button variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setNewInvoice({})}>
                New invoice
              </Button>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-7 lg:px-8">
            <Outlet />
          </main>
        </div>
      </div>
      {newInvoice && (
        <InvoiceForm
          clientId={newInvoice.clientId}
          onClose={() => setNewInvoice(null)}
          onSaved={(invoice) => {
            setNewInvoice(null);
            navigate(`/invoices/${invoice.id}`);
          }}
        />
      )}
    </NewInvoiceContext.Provider>
  );
}
