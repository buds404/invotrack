import { clsx } from "clsx";
import { BellRing, FileText, FileUp, Menu, Plus, Search, Send, Settings, Sun, Users, X } from "lucide-react";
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

/**
 * The InvoTrack mark: an arrow that loops around a check mark, a payment coming full circle.
 * `framed` draws it on its own teal tile (app icon, sign-in); unframed it sits on the teal rail.
 */
export function AppIcon({ className = "size-8", framed = true }: { className?: string; framed?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      {framed && <rect width="32" height="32" rx="9" className="fill-rail" />}
      <path d="M23.2 11.2A8.6 8.6 0 1 0 24.6 17" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <path
        d="M24.8 7.4v4.8H20"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11.8 16.4l3 3 5.4-5.8"
        fill="none"
        className="stroke-accent"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The wordmark: "invo" in ink, "track" in the brand's darker mint. */
export function Wordmark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <span className={clsx("font-semibold tracking-[-0.04em]", onDark ? "text-white" : "text-ink", className)}>
      invo<span className={onDark ? "text-accent" : "text-accent-ink"}>track</span>
    </span>
  );
}

const NAV: NavItem[] = [
  { to: "/", label: "Today", icon: Sun, end: true },
  { to: "/invoices", label: "Invoices", icon: FileText },
  { to: "/clients", label: "Clients", icon: Users },
  { to: "/import", label: "Import", icon: FileUp },
  { to: "/reminders", label: "Emails", icon: BellRing },
  { to: "/activity", label: "Activity", icon: Send },
];

/** First letter of a name for the avatar tile. */
export function initial(name: string): string {
  return (name.trim()[0] ?? "?").toUpperCase();
}

/** The dark navigation rail. Icons with short labels; the current page sits on a mint tile. */
function Rail({ onNavigate }: { onNavigate?: () => void }) {
  const dashboard = useDashboard();
  const { user } = useAuth();
  const overdue = dashboard.data?.overdue.count ?? 0;

  return (
    <nav className="flex h-full flex-col items-center bg-rail py-5 text-white" aria-label="Main">
      <NavLink to="/" onClick={onNavigate} aria-label="InvoTrack home" className="mb-7">
        <AppIcon className="size-10" framed={false} />
      </NavLink>
      <ul className="flex flex-col gap-2">
        {NAV.map((item) => (
          <RailItem
            key={item.to}
            item={{
              ...item,
              count: item.to === "/invoices" ? overdue : undefined,
            }}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
      <div className="mt-auto flex flex-col items-center gap-3">
        <ul>
          <RailItem item={{ to: "/settings", label: "Settings", icon: Settings }} onNavigate={onNavigate} />
        </ul>
        <NavLink
          to="/profile"
          onClick={onNavigate}
          className="group flex w-[64px] flex-col items-center gap-1 text-[11px] font-medium"
          title={`${user.name}: your profile`}
        >
          {({ isActive }) => (
            <>
              <span
                className={clsx(
                  "flex size-10 items-center justify-center rounded-xl text-[14px] font-semibold transition-colors",
                  isActive ? "bg-accent text-rail" : "bg-white/15 text-white group-hover:bg-white/25",
                )}
              >
                {initial(user.name)}
              </span>
              <span className={isActive ? "text-white" : "text-white/60 group-hover:text-white"}>You</span>
            </>
          )}
        </NavLink>
      </div>
    </nav>
  );
}

function RailItem({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <li>
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        className="group flex w-[64px] flex-col items-center gap-1 text-[11px] font-medium"
        title={item.count ? `${item.label} · ${item.count} late` : item.label}
      >
        {({ isActive }) => (
          <>
            <span
              className={clsx(
                "relative flex size-10 items-center justify-center rounded-xl transition-colors",
                isActive ? "bg-accent text-rail" : "text-white/65 group-hover:bg-white/10 group-hover:text-white",
              )}
            >
              <Icon className="size-[19px]" strokeWidth={isActive ? 2.25 : 1.9} />
              {item.count ? (
                <span className="tabular absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-bad px-1 text-[10px] font-bold text-white ring-2 ring-rail">
                  {item.count}
                </span>
              ) : null}
            </span>
            <span className={isActive ? "text-white" : "text-white/60 group-hover:text-white"}>{item.label}</span>
          </>
        )}
      </NavLink>
    </li>
  );
}

/** Mail status pill for the top bar: a test inbox is called out so nobody thinks clients were emailed. */
function MailStatus() {
  const { data: s } = useSettings();
  const next = useDashboard().data?.next_run_at;
  if (!s) return null;
  return (
    <NavLink
      to="/settings"
      className="hidden items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-ink-3 hover:bg-fill md:flex"
      title={
        s.demo_mode
          ? "Demo: no email is sent, and the data resets every night"
          : s.mail_is_test_inbox
            ? "Emails go to the test inbox, not to clients"
            : `Sending through ${s.smtp_host}`
      }
    >
      <span className={clsx("size-2 rounded-full", s.mail_is_test_inbox ? "bg-accent" : "bg-ok")} />
      <span className="font-medium text-ink-2">
        {s.demo_mode ? "Demo" : s.mail_is_test_inbox ? "Test inbox" : "Live email"}
      </span>
      {s.scheduler_enabled && next && <span>· next check {formatDateTime(next)}</span>}
    </NavLink>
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
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-4"
        strokeWidth={2}
      />
      <input
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search invoices"
        aria-label="Search invoices"
        maxLength={100}
        className="h-9 w-full rounded-lg border border-line bg-surface pr-9 pl-8 text-[14px] placeholder:text-ink-4 focus:border-accent focus:shadow-[0_0_0_3px_rgb(63_191_155/0.3)] focus:outline-none"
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
      <div className="min-h-screen lg:grid lg:grid-cols-[80px_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-screen lg:block">
          <Rail />
        </aside>

        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-20 animate-fade-in shadow-pop">
              <button
                className="absolute top-4 -right-11 flex size-9 items-center justify-center rounded-lg bg-surface text-ink-2"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
              >
                <X className="size-4" />
              </button>
              <Rail onNavigate={() => setOpen(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-md">
            <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center gap-3 px-5 lg:px-10">
              <button
                className="rounded-lg p-1.5 text-ink-2 hover:bg-fill lg:hidden"
                onClick={() => setOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="size-5" />
              </button>
              <GlobalSearch />
              <div className="ml-auto flex items-center gap-3">
                <MailStatus />
                <Button
                  variant="primary"
                  icon={<Plus className="size-4" strokeWidth={2.25} />}
                  onClick={() => setNewInvoice({})}
                >
                  New invoice
                </Button>
              </div>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 py-8 lg:px-10">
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
