"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

// Phone numbers to text, with the matter's people to pick from (like To in an
// email): click the box and the list opens; tick everyone to text (tick again to
// take them off). Numbers can be typed too, separated by commas.

export type PhonePerson = { name: string; phone: string; role: string };

export const phoneParts = (v: string) => v.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
export const digitsOf = (p: string) => p.replace(/\D/g, "").slice(-10);

export default function PhoneField({ value, onChange, people }: { value: string; onChange: (v: string) => void; people: PhonePerson[] | null }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const chosen = phoneParts(value).map(digitsOf);
  const typing = /[,;]\s*$/.test(value) ? "" : (value.split(/[,;]/).pop() ?? "").trim().toLowerCase();
  const has = (p: PhonePerson) => chosen.includes(digitsOf(p.phone));
  const fits = (p: PhonePerson) => !typing || has(p) || `${p.name} ${p.role}`.toLowerCase().includes(typing) || (digitsOf(typing).length >= 3 && digitsOf(p.phone).includes(digitsOf(typing)));
  const list = (people ?? []).filter(fits);

  function pick(p: PhonePerson) {
    const all = phoneParts(value);
    if (has(p)) {
      const left = all.filter((x) => digitsOf(x) !== digitsOf(p.phone));
      onChange(left.join(", ") + (left.length ? ", " : ""));
    } else {
      // Replace a half-typed name with the person's number.
      const last = all[all.length - 1] ?? "";
      const half = !!typing && digitsOf(last).length < 10;
      onChange([...(half ? all.slice(0, -1) : all), p.phone].join(", ") + ", ");
    }
  }

  return (
    <div ref={box} className="relative">
      <input
        value={value}
        onChange={(e) => (onChange(e.target.value), setOpen(true))}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => (e.key === "Escape" || e.key === "Tab") && setOpen(false)}
        placeholder={people?.length ? "Pick from the list, or type a number" : "(732) 555-0100 (several: separate with commas)"}
        autoComplete="off"
        className="w-full bg-white border border-line rounded-xl px-3 py-2.5 text-[14px] outline-none"
      />
      {open && list.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white rounded-xl border border-[#E8E6E2] p-1.5 max-h-[300px] overflow-y-auto">
          <div className="flex items-center gap-2 px-2.5 pb-1 text-[11px] text-muted">
            <span className="flex-1">Tick everyone to text (tick again to remove)</span>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)} className="text-[11.5px] font-semibold text-ink px-2 py-0.5 rounded-full bg-[#F3F2F0] hover:bg-[#E7E5E1]">
              Done
            </button>
          </div>
          <div className="px-2.5 pt-1.5 pb-1 font-mono text-[10.5px] uppercase tracking-wider text-muted">On this matter</div>
          {list.map((p) => (
            <button
              key={`${p.name}-${p.phone}`}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
              className={`w-full flex items-center gap-2.5 text-left px-2.5 py-1.5 rounded-lg ${has(p) ? "bg-[#E8F6EE]" : "hover:bg-[#F3F2F0]"}`}
            >
              <span className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${has(p) ? "bg-[#2F9E5A] border-[#2F9E5A] text-white" : "border-[#C9C6BF]"}`}>{has(p) && <Check size={10} strokeWidth={3} />}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[13.5px] font-medium truncate">
                  {p.name} <span className="text-muted font-normal">({p.role})</span>
                </span>
                <span className="block text-[12px] text-muted truncate">{p.phone}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
