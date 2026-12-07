"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

// "14:30" ⇄ 12-hour parts.
const to12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return { text: `${h % 12 || 12}:${String(m).padStart(2, "0")}`, pm: h >= 12 };
};
const from12 = (h12: number, m: number, pm: boolean) => `${String((h12 % 12) + (pm ? 12 : 0)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

// What was typed ("9", "915", "9:15", "9.15", "9:15 pm") → "HH:MM", keeping AM/PM unless typed.
function parseTyped(v: string, pm: boolean): string | null {
  const s = v.trim().toLowerCase();
  const ap = /p/.test(s) ? true : /a/.test(s) ? false : pm;
  const digits = s.replace(/[^0-9:.]/g, "");
  let h: number, m: number;
  const sep = digits.match(/^(\d{1,2})[:.](\d{1,2})$/);
  if (sep) [h, m] = [Number(sep[1]), Number(sep[2])];
  else if (/^\d{1,2}$/.test(digits)) [h, m] = [Number(digits), 0];
  else if (/^\d{3,4}$/.test(digits)) [h, m] = [Number(digits.slice(0, -2)), Number(digits.slice(-2))];
  else return null;
  if (m > 59 || h > 23) return null;
  if (h > 12 || h === 0) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; // typed as 24-hour (13:00, 0:30)
  return from12(h, m, ap);
}

function StepperRow({ children, onPrev, onNext, label }: { children: React.ReactNode; onPrev: () => void; onNext: () => void; label: string }) {
  return (
    <div className="flex items-center justify-between px-1">
      <button type="button" onClick={onPrev} aria-label={`Earlier ${label}`} className="text-muted hover:text-ink p-1">
        <ChevronLeft size={15} strokeWidth={1.75} />
      </button>
      {children}
      <button type="button" onClick={onNext} aria-label={`Later ${label}`} className="text-muted hover:text-ink p-1">
        <ChevronRight size={15} strokeWidth={1.75} />
      </button>
    </div>
  );
}

// Start or end of an event: the time (12-hour, with an AM / PM switch; arrows
// move 30 minutes; the time can also be typed) over the date (arrows move a day).
export function TimeDateBox({
  time,
  onTimeChange,
  dateLabel,
  onTimePrev,
  onTimeNext,
  onDatePrev,
  onDateNext,
}: {
  time: string; // "HH:MM", 24-hour
  onTimeChange: (t: string) => void;
  dateLabel: string;
  onTimePrev: () => void;
  onTimeNext: () => void;
  onDatePrev: () => void;
  onDateNext: () => void;
}) {
  const { text, pm } = to12(time);
  const [draft, setDraft] = useState<string | null>(null); // while typing
  const cancelled = useRef(false);
  const commit = () => {
    if (draft !== null && !cancelled.current) {
      const t = parseTyped(draft, pm);
      if (t) onTimeChange(t);
    }
    cancelled.current = false;
    setDraft(null);
  };
  const setPm = (wantPm: boolean) => {
    if (wantPm === pm) return;
    const [h, m] = time.split(":").map(Number);
    onTimeChange(from12(h % 12 || 12, m, wantPm));
  };
  const half = (on: boolean) => `px-2 py-0.5 text-[12px] font-semibold rounded-full transition-colors ${on ? "bg-white text-ink shadow-[0_0_0_1px_#E3E0DB]" : "text-muted hover:text-ink"}`;
  return (
    <div className="flex-1 bg-card-alt rounded-xl py-2.5">
      <StepperRow onPrev={onTimePrev} onNext={onTimeNext} label="time">
        <span className="flex items-center gap-2">
          <input
            value={draft ?? text}
            onFocus={(e) => {
              setDraft(text);
              e.currentTarget.select();
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                cancelled.current = true;
                e.currentTarget.blur();
              }
            }}
            aria-label="Time"
            title="Type a time, e.g. 9:15 or 2:30 pm"
            className="w-[52px] bg-transparent text-right text-[15px] font-medium outline-none rounded focus:bg-white focus:px-1"
          />
          <span className="inline-flex items-center bg-[#E9E7E4] rounded-full p-0.5" role="group" aria-label="AM or PM">
            <button type="button" onClick={() => setPm(false)} aria-pressed={!pm} className={half(!pm)}>
              AM
            </button>
            <button type="button" onClick={() => setPm(true)} aria-pressed={pm} className={half(pm)}>
              PM
            </button>
          </span>
        </span>
      </StepperRow>
      <div className="border-t border-line my-2" />
      <StepperRow onPrev={onDatePrev} onNext={onDateNext} label="date">
        <span className="text-[15px] font-medium">{dateLabel}</span>
      </StepperRow>
    </div>
  );
}
