import { clsx } from "clsx";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useState } from "react";

interface Toast {
  id: number;
  message: string;
  tone: "ok" | "bad";
}

const ToastContext = createContext<(message: string, tone?: "ok" | "bad") => void>(() => undefined);

export function useToast() {
  return useContext(ToastContext);
}

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((message: string, tone: "ok" | "bad" = "ok") => {
    const id = nextId++;
    setToasts((current) => [...current.slice(-2), { id, message, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), tone === "bad" ? 6000 : 3500);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex flex-col items-end gap-2" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === "bad" ? "alert" : "status"}
            className="pointer-events-auto flex max-w-sm animate-pop-in items-start gap-2.5 rounded-lg bg-ink px-3.5 py-2.5 text-[13px] text-white shadow-pop"
          >
            {toast.tone === "ok" ? (
              <CheckCircle2 className="mt-px size-4 shrink-0 text-brand-300" />
            ) : (
              <AlertCircle className={clsx("mt-px size-4 shrink-0 text-[#f7a49c]")} />
            )}
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
