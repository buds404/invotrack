import { clsx } from "clsx";
import { LogOut, Menu, Plus, Search, X } from "lucide-react";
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
  number: string;
  count?: number;
  end?: boolean;
}

const NewInvoiceContext = createContext<(clientId?: number) => void>(() => undefined);

/** Opens the "New invoice" dialog from anywhere. */
export function useNewInvoice() {
  return useContext(NewInvoiceContext);
}

export function AppIcon({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" className="fill-ink" />
      <path d="M10 7h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5V7Z" className="fill-paper" />
      <path d="M13 12h6M13 15.5h6M13 19h3.5" className="stroke-ink" strokeWidth="1.6" />
      <rect x="22" y="22" width="6" height="6" className="fill-accent" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <AppIcon />
      <div className="text-[20px] leading-none font-semibold tracking-[-0.06em] uppercase">InvoTrack</div>
    </div>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const dashboard = useDashboard();
  const settings = useSettings();
  const { user, version, signOut } = useAuth();
  const overdue = dashboard.data?.overdue.count ?? 0;

  const primary: NavItem[] = [
    { to: "/", label: "Dashboard", number: "01", end: true },
    { to: "/invoices", label: "Invoices", number: "02", count: overdue },
    { to: "/clients", label: "Clients", number: "03" },
    { to: "/import", label: "Import CSV", number: "04" },
  ];
  const reminders: NavItem[] = [
    { to: "/reminders", label: "Reminder emails", number: "05" },
    { to: "/activity", label: "Email activity", number: "06" },
  ];

  const s = settings.data;
  const next = dashboard.data?.next_run_at;

  return (
    <nav className="flex h-full flex-col px-5 py-5" aria-label="Main">
      <div className="pb-8">
        <Logo />
      </div>
      <div className="label-mono mb-2 border-b border-ink pb-2 text-ink-3">Billing</div>
      <ul>
        {primary.map((item) => (
          <NavRow key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </ul>
      <div className="label-mono mt-6 mb-2 border-b border-ink pb-2 text-ink-3">Reminders</div>
      <ul>
        {reminders.map((item) => (
          <NavRow key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </ul>
      <div className="mt-auto space-y-4">
        <ul className="border-b border-line pb-2">
          <NavRow item={{ to: "/settings", label: "Settings", number: "07" }} onNavigate={onNavigate} />
        </ul>
        {s && (
          <div className="text-[12px] leading-[17px]">
            <div className="label-mono flex items-center gap-2 text-ink">
              <span className={clsx("size-2", s.mail_is_test_inbox ? "bg-soon" : "bg-ok")} />
              {s.mail_is_test_inbox ? "Test inbox" : "Live email"}
            </div>
            <div className="mt-1 text-ink-3">
              {s.mail_is_test_inbox ? "Emails don't reach clients yet" : `Sending through ${s.smtp_host}`}
            </div>
            {s.scheduler_enabled && next && <div className="text-ink-3">Next check {formatDateTime(next)}</div>}
          </div>
        )}
        <div className="flex items-center gap-2.5 border-t border-line pt-4">
          <div className="flex size-7 shrink-0 items-center justify-center bg-ink text-[12px] font-semibold text-paper">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[13px] font-medium">{user.name}</div>
            <div className="label-mono truncate text-[10px] text-ink-4">v{version}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="p-1.5 text-ink-3 hover:text-accent"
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
  return (
    <li>
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        className={({ isActive }) =>
          clsx(
            "group flex h-8 items-center gap-3 text-[14px] transition-colors",
            isActive ? "font-medium text-ink" : "text-ink-2 hover:text-accent",
          )
        }
      >
        {({ isActive }) => (
          <>
            <span className={clsx("label-mono w-5", isActive ? "text-accent" : "text-ink-4")}>{item.number}</span>
            <span className="flex-1">{item.label}</span>
            {isActive && <span className="size-1.5 bg-accent" aria-hidden />}
            {item.count ? (
              <span className="label-mono tabular text-bad" title={`${item.count} overdue`}>
                [{item.count}]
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
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-4" strokeWidth={2} />
      <input
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search invoices"
        aria-label="Search invoices"
        maxLength={100}
        className="h-9 w-full border border-line-strong bg-surface pr-9 pl-8 text-[14px] placeholder:text-ink-4 focus:border-ink focus:shadow-[inset_0_0_0_1px_var(--color-ink)] focus:outline-none"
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
            <div className="absolute inset-0 bg-ink/25" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-64 animate-fade-in bg-canvas shadow-pop">
              <button
                className="absolute top-5 right-3 p-1 text-ink-3 hover:text-accent"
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
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-canvas/90 px-5 backdrop-blur-md lg:px-8">
            <button
              className="p-1.5 text-ink-2 hover:text-accent lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="size-5" />
            </button>
            <GlobalSearch />
            <div className="ml-auto">
              <Button variant="primary" icon={<Plus className="size-4" strokeWidth={2.25} />} onClick={() => setNewInvoice({})}>
                New invoice
              </Button>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1240px] flex-1 px-5 py-8 lg:px-8">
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
