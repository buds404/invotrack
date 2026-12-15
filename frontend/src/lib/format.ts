// Formatting helpers. Calendar dates ("2026-12-31") carry no time zone and are shown as is.

const dateFmt = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" });
const shortDateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const relFmt = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });

function parseDay(iso: string): Date | null {
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
}

/** "2026-11-28" -> "Nov 28, 2026" */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const day = parseDay(iso);
  return day ? dateFmt.format(day) : iso;
}

/** "2026-11-28" -> "Nov 28" */
export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const day = parseDay(iso);
  return day ? shortDateFmt.format(day) : iso;
}

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTimeFmt.format(new Date(iso)) : "";
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  if (abs < 3600) return relFmt.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return relFmt.format(Math.round(seconds / 3600), "hour");
  if (abs < 86400 * 7) return relFmt.format(Math.round(seconds / 86400), "day");
  return formatDateTime(iso);
}

/** Whole days from `today` to `iso` (both calendar dates). */
export function daysBetween(today: string, iso: string): number {
  const a = parseDay(today);
  const b = parseDay(iso);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** "in 3 days", "today", "tomorrow", "5 days ago" for a calendar date. */
export function relativeDay(today: string, iso: string): string {
  const days = daysBetween(today, iso);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

const moneyCache = new Map<string, Intl.NumberFormat>();

export function formatMoney(
  amount: string | number | null | undefined,
  currency: string,
  options: { compact?: boolean; cents?: boolean } = {},
): string {
  if (amount == null || amount === "") return "";
  const value = typeof amount === "number" ? amount : Number(amount);
  if (Number.isNaN(value)) return String(amount);
  const key = `${currency}|${options.compact ? 1 : 0}|${options.cents === false ? 0 : 1}`;
  let fmt = moneyCache.get(key);
  if (!fmt) {
    try {
      fmt = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
        notation: options.compact ? "compact" : "standard",
        minimumFractionDigits: options.compact || options.cents === false ? 0 : 2,
        maximumFractionDigits: options.compact ? 1 : options.cents === false ? 0 : 2,
      });
    } catch {
      fmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    moneyCache.set(key, fmt);
  }
  return fmt.format(value);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** "2026-12" -> "Dec" */
export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short" }).format(new Date(y ?? 2000, (m ?? 1) - 1, 1));
}

export function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(iso: string, days: number): string {
  const day = parseDay(iso) ?? new Date();
  day.setDate(day.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
