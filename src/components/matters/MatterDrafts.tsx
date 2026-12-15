"use client";

import { useEffect, useState } from "react";
import { Mail, MessageSquare, ShieldCheck, FileText, Trash2, PencilLine } from "lucide-react";
import { savedTime } from "@/lib/drafts/useDraft";

// The signed-in person's drafts on this matter (emails, texts, secure messages,
// documents), to pick up where they left off.

type Item = { key: string; kind: "email" | "portal" | "text" | "document"; title: string; updatedAt: string };

const ICON = { email: Mail, text: MessageSquare, portal: ShieldCheck, document: FileText };
const LABEL = { email: "Email", text: "Text", portal: "Secure message", document: "Document" };

export default function MatterDrafts({ matterId, version, onOpen }: { matterId: string; version: number; onOpen: (kind: Item["kind"], key: string) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    let live = true;
    // A moment's wait: a window just closed may still be saving its draft.
    const t = setTimeout(() => {
      fetch(`/api/drafts?matterId=${matterId}`)
        .then((r) => (r.ok ? r.json() : { drafts: [] }))
        .then((d: { drafts?: Item[] }) => live && setItems(d.drafts ?? []))
        .catch(() => undefined);
    }, version ? 900 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [matterId, version]);

  if (!items.length) return null;
  async function remove(key: string) {
    if (!window.confirm("Delete this draft?")) return;
    setItems((l) => l.filter((x) => x.key !== key));
    await fetch(`/api/drafts?key=${encodeURIComponent(key)}`, { method: "DELETE" }).catch(() => undefined);
  }
  const hint = (i: Item) =>
    i.kind === "portal"
      ? "Continue it in Secure messages above."
      : i.kind === "document"
        ? "Continue it under Documents → Create document."
        : i.kind === "email" && !i.key.endsWith(":new")
          ? "A reply or forward: open that email and click Reply or Forward again to continue."
          : null;

  return (
    <div className="rounded-2xl border border-[#E8E6E2] bg-[#FBFAF8] px-4 py-3">
      <div className="text-[13px] font-semibold mb-2 flex items-center gap-1.5">
        <PencilLine size={14} className="text-muted" /> Your drafts ({items.length})
      </div>
      <div className="flex flex-col gap-1">
        {items.map((i) => {
          const Icon = ICON[i.kind];
          const h = hint(i);
          return (
            <div key={i.key} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white">
              <Icon size={14} className="text-muted flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] truncate">
                  <span className="text-muted">{LABEL[i.kind]}:</span> {i.title || "(untitled)"}
                </div>
                <div className="text-[11.5px] text-muted">Saved {savedTime(i.updatedAt)}{h ? ` · ${h}` : ""}</div>
              </div>
              {!h && (
                <button onClick={() => onOpen(i.kind, i.key)} className="bg-btn hover:bg-btn-hover px-3 py-1.5 rounded-full text-[12.5px] font-medium flex-shrink-0">
                  Continue
                </button>
              )}
              <button onClick={() => void remove(i.key)} aria-label="Delete draft" title="Delete draft" className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-[#9F1D1D] hover:bg-[#FDECEC] flex-shrink-0">
                <Trash2 size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
