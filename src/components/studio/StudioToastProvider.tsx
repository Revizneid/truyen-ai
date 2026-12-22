"use client";

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, Check, X } from "lucide-react";

interface StudioNotice {
  id: number;
  kind: "success" | "error";
  text: string;
}

interface StudioToastContextValue {
  showNotice: (message: string, kind?: "success" | "error") => void;
}

const StudioToastContext = createContext<StudioToastContextValue | null>(null);

export function useStudioToast(): StudioToastContextValue {
  const ctx = useContext(StudioToastContext);
  if (!ctx) {
    throw new Error("useStudioToast must be used within StudioToastProvider");
  }
  return ctx;
}

export function StudioToastProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<StudioNotice[]>([]);
  const seqRef = useRef(0);

  const showNotice = useCallback((message: string, kind?: "success" | "error") => {
    const resolvedKind =
      kind ??
      (/^(không thể|lỗi|chưa |vui lòng|thiếu|sai )/i.test(message.trim())
        ? "error"
        : "success");
    const id = ++seqRef.current;
    setNotices((prev) => [...prev.slice(-3), { id, kind: resolvedKind, text: message }]);
    if (resolvedKind === "success") {
      setTimeout(() => {
        setNotices((prev) => prev.filter((item) => item.id !== id));
      }, 4000);
    }
  }, []);

  return (
    <StudioToastContext.Provider value={{ showNotice }}>
      {children}
      {notices.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[60] flex w-full max-w-md flex-col gap-2 px-4 sm:px-0"
        >
          {notices.map((item) => (
            <div
              key={item.id}
              role={item.kind === "error" ? "alert" : "status"}
              aria-live={item.kind === "error" ? "assertive" : "polite"}
              className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs shadow-lg backdrop-blur-sm ${
                item.kind === "error"
                  ? "border-red-500/50 bg-elevated text-red-700 dark:border-red-700 dark:text-red-300"
                  : "border-ink/30 bg-elevated text-ink"
              }`}
            >
              <span className="flex items-start gap-2 leading-relaxed">
                {item.kind === "error" ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <span>{item.text}</span>
              </span>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() =>
                  setNotices((prev) => prev.filter((n) => n.id !== item.id))
                }
                className="rounded p-0.5 text-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </StudioToastContext.Provider>
  );
}

