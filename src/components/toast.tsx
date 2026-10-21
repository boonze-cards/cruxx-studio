"use client";

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ToastVariant = "default" | "success" | "error";

interface ToastItem {
  id: number;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastApi {
  toast: (item: { title: string; description?: string; variant?: ToastVariant }) => void;
  error: (title: string, description?: string) => void;
  success: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    ({
      title,
      description,
      variant = "default",
    }: {
      title: string;
      description?: string;
      variant?: ToastVariant;
    }) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev, { id, title, description, variant }]);
      window.setTimeout(() => dismiss(id), 4500);
    },
    [dismiss]
  );

  const error = useCallback(
    (title: string, description?: string) => void toast({ title, description, variant: "error" }),
    [toast]
  );
  const success = useCallback(
    (title: string, description?: string) => void toast({ title, description, variant: "success" }),
    [toast]
  );

  return (
    <ToastContext.Provider value={{ toast, error, success }}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <button
            key={t.id}
            onClick={() => dismiss(t.id)}
            className={`pointer-events-auto flex flex-col items-start gap-0.5 rounded-xl border px-4 py-3 text-left shadow-lg backdrop-blur transition-all ${
              t.variant === "success"
                ? "border-success/40 bg-card text-foreground"
                : t.variant === "error"
                  ? "border-destructive/50 bg-card text-foreground"
                  : "border-border bg-card text-foreground"
            }`}
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              {t.variant === "success" && <Dot className="bg-success" />}
              {t.variant === "error" && <Dot className="bg-destructive" />}
              {t.title}
            </span>
            {t.description && (
              <span className="text-xs text-muted-foreground">{t.description}</span>
            )}
          </button>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function Dot({ className }: { className: string }) {
  return <span className={`h-2 w-2 shrink-0 rounded-full ${className}`} />;
}
