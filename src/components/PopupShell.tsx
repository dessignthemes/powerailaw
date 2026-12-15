"use client";

import { useEffect, useState } from "react";
import { X, Minus, ChevronUp } from "lucide-react";

// A pop-up window whose title stays at the top and whose action buttons (Send,
// Save…) stay at the bottom, always visible: only the middle scrolls. It fits
// the screen (full screen on a phone, wider on large monitors), and can be
// minimized to a bar in the corner to look at or copy something from LawPower
// behind it; nothing typed is lost.

type Props = {
  title: string;
  extra?: React.ReactNode; // next to the title (e.g. "Draft saved 10:32 PM")
  footer?: React.ReactNode; // the action buttons, always visible
  onClose: () => void;
  minimizable?: boolean;
  size?: "md" | "lg";
  dialogProps?: React.HTMLAttributes<HTMLDivElement>; // e.g. drag-and-drop handlers
  closeOnBackdrop?: boolean;
  children: React.ReactNode;
};

export default function PopupShell({ title, extra, footer, onClose, minimizable = true, size = "md", dialogProps, closeOnBackdrop = true, children }: Props) {
  const [min, setMin] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !min) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, min]);

  const width = size === "lg" ? "sm:max-w-[760px] xl:max-w-[880px] 2xl:max-w-[980px]" : "sm:max-w-[640px] xl:max-w-[720px] 2xl:max-w-[800px]";
  return (
    <>
      {/* Minimized: a bar in the corner; the window (and what's typed) stays as it was. */}
      {min && (
        <div className="fixed bottom-4 right-4 z-50 w-[min(360px,calc(100vw-2rem))] bg-white border border-[#E3E0DB] rounded-2xl shadow-xl flex items-center gap-1 pl-4 pr-1.5 py-1.5">
          <button onClick={() => setMin(false)} className="flex-1 min-w-0 text-left text-[13.5px] font-semibold truncate py-1.5" title="Open again">
            {title}
          </button>
          <button onClick={() => setMin(false)} aria-label="Open again" title="Open again" className="w-8 h-8 rounded-full hover:bg-[#F3F2F0] flex items-center justify-center text-muted hover:text-ink">
            <ChevronUp size={16} />
          </button>
          <button onClick={onClose} aria-label="Close" title="Close" className="w-8 h-8 rounded-full hover:bg-[#F3F2F0] flex items-center justify-center text-muted hover:text-ink">
            <X size={15} />
          </button>
        </div>
      )}
      <div className={`fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-black/30 sm:px-4 sm:py-4 ${min ? "hidden" : ""}`} onClick={closeOnBackdrop ? onClose : undefined}>
        <div
          {...dialogProps}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label={title}
          className={`bg-cream w-full ${width} h-[100dvh] sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl flex flex-col overflow-hidden shadow-xl`}
        >
          <div className="flex items-center justify-between gap-2 px-5 sm:px-6 pt-4 sm:pt-5 pb-2 flex-shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="text-[15px] font-semibold truncate">{title}</div>
              {extra}
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {minimizable && (
                <button onClick={() => setMin(true)} aria-label="Minimize" title="Minimize: look at or copy something from LawPower, then open it again" className="w-8 h-8 rounded-full hover:bg-[#ECEAE6] flex items-center justify-center text-muted hover:text-ink">
                  <Minus size={16} />
                </button>
              )}
              <button onClick={onClose} aria-label="Close" title="Close" className="w-8 h-8 rounded-full hover:bg-[#ECEAE6] flex items-center justify-center text-muted hover:text-ink">
                <X size={17} strokeWidth={1.75} />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
          {footer && <div className="flex-shrink-0 border-t border-line bg-cream px-5 sm:px-6 py-3">{footer}</div>}
        </div>
      </div>
    </>
  );
}
