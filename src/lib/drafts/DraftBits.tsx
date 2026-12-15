"use client";

import { useState } from "react";
import { Loader2, Save, Check, RotateCcw } from "lucide-react";
import { savedTime } from "@/lib/drafts/useDraft";

// "Draft saved 10:32 PM" next to a composer's title.
export function DraftStatus({ status, savedAt, setup }: { status: string; savedAt: string | null; setup: string | null }) {
  if (setup) return <span className="text-[11.5px] text-[#8A4B14]" title={setup}>Drafts not set up yet</span>;
  if (status === "saving") return <span className="text-[11.5px] text-muted flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> Saving draft…</span>;
  if (status === "error") return <span className="text-[11.5px] text-[#B42318]">Draft not saved</span>;
  if (savedAt) return <span className="text-[11.5px] text-muted flex items-center gap-1"><Check size={11} /> Draft saved {savedTime(savedAt)}</span>;
  return null;
}

// Save draft: saves now, then (usually) closes the window.
export function SaveDraftButton({ onSave, disabled, className }: { onSave: () => Promise<boolean>; disabled?: boolean; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        setBusy(true);
        await onSave();
        setBusy(false);
      }}
      disabled={disabled || busy}
      className={className ?? "flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-4 py-2 rounded-full text-[13.5px] font-medium"}
      title="Keep it to finish later (it's also saved as you type)"
    >
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save draft
    </button>
  );
}

// "Your draft from … was brought back." with Discard.
export function RestoredNote({ savedAt, onDiscard }: { savedAt: string; onDiscard: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-[#EEF3FB] px-3 py-2 text-[12.5px]">
      <RotateCcw size={13} className="text-muted flex-shrink-0" />
      <span className="flex-1">Your draft from {savedTime(savedAt)} was brought back.</span>
      <button type="button" onClick={onDiscard} className="underline underline-offset-2 text-muted hover:text-ink">
        Discard draft
      </button>
    </div>
  );
}
