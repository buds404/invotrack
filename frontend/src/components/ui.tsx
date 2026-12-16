// Small, reusable building blocks. Styling lives here so pages stay readable.
//
// Spacing scale (4px steps): panels are inset 20px (p-5), list rows are 12px x 20px
// (py-3 px-5), and panels sit 24px apart (gap-6 / mt-6). Keep to these.
// Shape: rounded cards (rounded-xl) and controls (rounded-lg), 1px borders.

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, LoaderCircle, X } from "lucide-react";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { forwardRef } from "react";

// ------------------------------------------------------------------ Button

type Variant = "primary" | "secondary" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-brand-800 active:bg-brand-900 disabled:bg-ink-4",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-subtle hover:border-ink-4 disabled:text-ink-4",
  ghost: "text-ink-2 hover:bg-fill hover:text-ink disabled:text-ink-4",
  danger: "border border-line-strong bg-surface text-bad hover:border-bad hover:bg-bad-bg disabled:text-ink-4",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md";
  icon?: ReactNode;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon, loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors select-none disabled:cursor-not-allowed",
        size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-4 text-[14px]",
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-3.5 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={clsx(
        "inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-md border border-line-strong bg-surface px-1 text-[11px] font-medium text-ink-3",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

// ------------------------------------------------------------------ Layout

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={clsx("rounded-xl border border-line bg-surface", className)}>{children}</section>;
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex min-h-[64px] items-center justify-between gap-4 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-[16px] leading-5 font-semibold tracking-[-0.02em]">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
      </div>
      {action}
    </header>
  );
}

export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
}: {
  title: string;
  eyebrow?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {eyebrow && <div className="mb-1 text-[13px] font-medium text-ink-3">{eyebrow}</div>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-8 font-semibold tracking-[-0.03em]">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-[15px] leading-[22px] text-ink-3">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex flex-col items-center justify-center px-5 py-12 text-center", className)}>
      <div className="mb-3 flex size-10 items-center justify-center rounded-xl bg-fill text-ink-3">{icon}</div>
      <h3 className="text-[16px] font-semibold tracking-[-0.02em]">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-[13px] text-ink-3">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-md bg-fill", className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={clsx("size-4 animate-spin text-ink-3", className)} />;
}

// ------------------------------------------------------------------ Forms

const FIELD =
  "w-full rounded-lg border border-line-strong bg-surface text-[14px] text-ink transition-[border-color,box-shadow] placeholder:text-ink-4 focus:border-accent focus:shadow-[0_0_0_3px_rgb(63_191_155/0.3)] focus:outline-none disabled:bg-subtle disabled:text-ink-3";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function Input({ className, invalid, ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={clsx(
          FIELD,
          "h-9 px-3",
          invalid && "border-bad! focus:shadow-[0_0_0_3px_rgb(217_45_32/0.18)]!",
          className,
        )}
        {...rest}
      />
    );
  },
);

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={clsx(FIELD, "select-chevron h-9 appearance-none pr-8 pl-3", className)} {...rest}>
      {children}
    </select>
  );
}

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }
>(function Textarea({ className, invalid, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={clsx(FIELD, "px-3 py-2 leading-[21px]", invalid && "border-bad!", className)}
      {...rest}
    />
  );
});

/** Label, control, and either an error or a hint underneath. */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  optional,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline gap-1.5 text-[13px] font-medium text-ink-2">
        {label}
        {optional && <span className="font-normal text-ink-4">Optional</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-[12px] text-bad" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[12px] text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

/** On/off switch. */
export function Switch({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-200",
        checked ? "bg-switch-on" : "bg-fill-strong",
      )}
    >
      <span
        className={clsx(
          "inline-block size-5 rounded-full bg-white shadow-thumb transition-transform duration-200",
          checked ? "translate-x-[18px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

/** A segmented switch: options share one track, and the selected one sits on a white tile. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; count?: number; tone?: "bad" }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap gap-0.5 rounded-[10px] bg-fill-strong p-[3px]" role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx(
            "inline-flex h-[30px] items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors",
            value === option.value
              ? "bg-surface text-ink shadow-thumb"
              : "text-ink-2 hover:bg-surface/60 hover:text-ink",
          )}
        >
          {option.label}
          {option.count !== undefined && (
            <span
              className={clsx(
                "tabular",
                value === option.value
                  ? "text-ink-3"
                  : option.tone === "bad" && option.count
                    ? "font-semibold text-bad"
                    : "text-ink-4",
              )}
            >
              {option.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line px-5 py-3 text-[13px] text-ink-3">
      <span className="tabular">
        {from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="px-2"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="tabular px-1">
          {page} of {pages}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="px-2"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Badges

const TONES = {
  neutral: "bg-fill text-ink-2",
  muted: "bg-fill text-ink-3",
  soon: "bg-soon-bg text-soon",
  bad: "bg-bad-bg text-bad",
  "bad-strong": "bg-bad-deep text-white",
  "bad-max": "bg-bad-max text-white",
  ok: "bg-ok-bg text-ok",
  brand: "bg-accent-bg text-accent-ink",
} as const;

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "inline-flex h-[22px] items-center gap-1 rounded-md px-2 text-[12px] font-semibold whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

// ------------------------------------------------------------------ Dialog

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-5 pt-[10vh]"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="fixed inset-0 animate-fade-in bg-ink/25" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        className={clsx("relative w-full animate-pop-in rounded-2xl bg-surface shadow-pop", width)}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line p-5">
          <div>
            <h2 id="dialog-title" className="text-[18px] leading-6 font-semibold tracking-[-0.02em]">
              {title}
            </h2>
            {description && <p className="mt-1 text-[13px] text-ink-3">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-fill hover:text-ink"
            aria-label="Close"
          >
            <X className="size-3.5" strokeWidth={2.5} />
          </button>
        </header>
        {children && <div className="p-5">{children}</div>}
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-line p-5">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  danger,
  loading,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            className={danger ? "bg-bad! hover:bg-[#b42318]!" : undefined}
            loading={loading}
            onClick={onConfirm}
            autoFocus
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}

/** Label and value rows separated by 1px rules. */
export function DescriptionList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line text-[14px]">
      {items.map((item) => (
        <div key={item.label} className="flex items-baseline justify-between gap-4 px-5 py-3">
          <dt className="shrink-0 text-ink-3">{item.label}</dt>
          <dd className="min-w-0 text-right break-words text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
