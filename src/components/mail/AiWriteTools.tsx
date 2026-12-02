"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles, Languages, Loader2, Undo2, ChevronDown } from "lucide-react";
import { LANGUAGES } from "@/lib/ai/languages";

// "Improve with AI" and "Translate using AI" under an email or text draft.
// Uses AI credits only when clicked. The rewritten draft replaces the text in
// the box, and Undo puts the previous version back.
export default function AiWriteTools({ text, onChange, kind }: { text: string; onChange: (t: string) => void; kind: "email" | "sms" }) {
  const [busy, setBusy] = useState<"improve" | "translate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previous, setPrevious] = useState<{ text: string; ai: string; label: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  // Once the person edits the AI's version, Undo would throw their edits away: hide it.
  const canUndo = !!previous && text === previous.ai;

  async function run(mode: "improve" | "translate", language?: string) {
    setMenu(false);
    if (!text.trim()) return setError("Type the message first.");
    setBusy(mode);
    setError(null);
    try {
      const res = await fetch("/api/ai/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, kind, mode, language }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "The AI couldn't do that. Please try again.");
      const ai = String(d.text ?? text);
      setPrevious({ text, ai, label: mode === "translate" ? `Translated to ${language}` : "Improved with AI" });
      onChange(ai);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const pill = "flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-3 py-1.5 rounded-full text-[12.5px] font-medium transition-colors";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void run("improve")} disabled={!!busy || !text.trim()} className={pill}>
          {busy === "improve" ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} strokeWidth={1.75} />}
          {busy === "improve" ? "Improving…" : "Improve with AI"}
        </button>
        <div ref={menuRef} className="relative">
          <button type="button" onClick={() => setMenu((m) => !m)} disabled={!!busy || !text.trim()} className={pill} aria-haspopup="listbox" aria-expanded={menu}>
            {busy === "translate" ? <Loader2 size={13} className="animate-spin" /> : <Languages size={13} strokeWidth={1.75} />}
            {busy === "translate" ? "Translating…" : "Translate using AI"}
            <ChevronDown size={12} />
          </button>
          {menu && (
            <div role="listbox" className="absolute left-0 bottom-full mb-1.5 z-10 w-[220px] max-h-[260px] overflow-y-auto bg-white border border-line rounded-2xl p-1.5">
              <div className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold text-muted">Translate to</div>
              {LANGUAGES.map((l) => (
                <button key={l} type="button" role="option" aria-selected={false} onClick={() => void run("translate", l)} className="w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] hover:bg-chip">
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
        {canUndo && previous && !busy && (
          <button type="button" onClick={() => { onChange(previous.text); setPrevious(null); }} className="flex items-center gap-1 text-[12.5px] text-muted hover:text-ink">
            <Undo2 size={13} /> Undo ({previous.label})
          </button>
        )}
      </div>
      {error && <div className="text-[12.5px] text-[#B42318]">{error}</div>}
      {!error && !canUndo && <div className="text-[11.5px] text-muted">Uses AI credits. Check the result before sending.</div>}
    </div>
  );
}
