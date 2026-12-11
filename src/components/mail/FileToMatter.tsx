"use client";

import { useState } from "react";
import { Briefcase, Loader2, X } from "lucide-react";
import ClickAway from "@/components/ClickAway";
import { menuPanel } from "@/lib/ui";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import type { MailProvider } from "@/lib/mail/types";

export function FileToMatter({
  provider,
  messageId,
  current,
  onChange,
}: {
  provider: MailProvider;
  messageId: string;
  current: { id: string; number: string | null; title: string } | null;
  onChange: (m: { id: string; number: string | null; title: string } | null) => void;
}) {
  const { matters, refreshMatters } = useWorkspaceData();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const list = matters
    .filter((m) => !["Closed", "Not proceeding"].includes(m.status) || m.id === current?.id)
    .filter((m) => !q.trim() || `${m.matterNumber ?? ""} ${m.title}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (b.matterSeq ?? 0) - (a.matterSeq ?? 0))
    .slice(0, 50);

  async function pick(matterId: string | null) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/mail/messages/${encodeURIComponent(messageId)}/matter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, matterId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "Couldn't file the email. Please try again.");
      const m = matterId ? matters.find((x) => x.id === matterId) : null;
      onChange(m ? { id: m.id, number: m.matterNumber ?? null, title: m.title } : null);
      setOpen(false);
      const att = d?.matter?.attachments as { added: string[]; skipped: { name: string; why: string }[] } | undefined;
      if (m && att) {
        const parts: string[] = [];
        if (att.added.length) parts.push(`${att.added.length} attachment${att.added.length === 1 ? "" : "s"} added to the matter's Documents`);
        if (att.skipped.length) parts.push(`not added: ${att.skipped.map((x) => `${x.name} (${x.why})`).join("; ")}`);
        setNotice(parts.length ? `Filed. ${parts.join(". ")}.` : "Filed. The attachments were already in the matter's Documents.");
      } else setNotice(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      {current ? (
        <span className="flex items-center gap-1 bg-[#E1E7F4] rounded-full pl-3 pr-1 py-0.5 text-[12.5px] font-medium">
          <a href={`/dashboard/matters/${current.id}`} title={current.title} className="font-semibold hover:underline">
            {current.number ?? current.title}
          </a>
          <button onClick={() => setOpen((o) => !o)} className="px-1.5 py-0.5 rounded-full hover:bg-[#E3E0DB] text-muted" title="Change matter">
            Change
          </button>
          <button onClick={() => void pick(null)} disabled={busy} aria-label="Take off matter" className="w-5 h-5 rounded-full hover:bg-[#E3E0DB] flex items-center justify-center">
            {busy ? <Loader2 size={11} className="animate-spin" /> : <X size={11} />}
          </button>
        </span>
      ) : (
        <button
          onClick={() => {
            if (!open) refreshMatters(); // include matters made since the page opened
            setOpen((o) => !o);
          }}
          className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-chip border border-btn text-[12.5px] font-medium hover:bg-btn transition-colors"
        >
          <Briefcase size={12} /> File to matter
        </button>
      )}
      {error && <div className="absolute left-0 top-full mt-1 text-[12px] text-[#B42318] whitespace-nowrap">{error}</div>}
      {notice && !error && (
        <div className="absolute left-0 top-full mt-1 z-30 w-[360px] bg-white border border-line rounded-xl px-3 py-2 text-[12.5px] flex gap-2">
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss" className="text-muted hover:text-ink flex-shrink-0">
            <X size={12} />
          </button>
        </div>
      )}
      {open && (
        <>
          <ClickAway onClose={() => setOpen(false)} />
          <div className={`absolute left-0 top-[calc(100%+12px)] z-50 ${menuPanel} w-[320px]`}>
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Matter number or name"
              className="w-full bg-[#F3F2F0] border border-[#E9E7E4] rounded-lg px-3 py-2 text-[13px] outline-none mb-1 focus:border-[#D1CDC6]"
            />
            <div className="max-h-[300px] overflow-y-auto">
              {list.length === 0 ? (
                <div className="px-3 py-2.5 text-[13px] text-muted">No matching matters</div>
              ) : (
                list.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => void pick(m.id)}
                    disabled={busy}
                    className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] hover:bg-[#F3F2F0] disabled:opacity-50"
                  >
                    {m.matterNumber && <span className="font-semibold flex-shrink-0">{m.matterNumber}</span>}
                    <span className="truncate text-muted">{m.title}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// "File to matter" for several picked emails at once.
export function BulkFilePicker({ busy, onPick }: { busy: boolean; onPick: (m: { id: string; number: string | null; title: string }) => void }) {
  const { matters, refreshMatters } = useWorkspaceData();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = matters
    .filter((m) => !["Closed", "Not proceeding"].includes(m.status))
    .filter((m) => !q.trim() || `${m.matterNumber ?? ""} ${m.title}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (b.matterSeq ?? 0) - (a.matterSeq ?? 0))
    .slice(0, 50);
  return (
    <div className="relative">
      <button
        onClick={() => {
          if (!open) refreshMatters();
          setOpen((o) => !o);
        }}
        disabled={busy}
        className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-btn text-[12.5px] font-medium hover:bg-btn transition-colors disabled:opacity-60"
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <Briefcase size={12} />} File to matter
      </button>
      {open && (
        <>
          <ClickAway onClose={() => setOpen(false)} />
          <div className={`absolute left-0 top-[calc(100%+8px)] z-50 ${menuPanel} w-[320px]`}>
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Matter number or name"
              className="w-full bg-[#F3F2F0] border border-[#E9E7E4] rounded-lg px-3 py-2 text-[13px] outline-none mb-1 focus:border-[#D1CDC6]"
            />
            <div className="max-h-[300px] overflow-y-auto">
              {list.length === 0 ? (
                <div className="px-3 py-2.5 text-[13px] text-muted">No matching matters</div>
              ) : (
                list.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setOpen(false);
                      onPick({ id: m.id, number: m.matterNumber ?? null, title: m.title });
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#F3F2F0] text-[13px]"
                  >
                    <span className="font-semibold">{m.matterNumber ?? ""}</span> <span className="text-muted">{m.title}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
