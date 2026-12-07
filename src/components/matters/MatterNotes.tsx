"use client";

import { useEffect, useState } from "react";
import { Loader2, Pin, PinOff, Pencil, Trash2, StickyNote, Search } from "lucide-react";
import { initialsFor } from "@/lib/initials";

// The matter's Notes tab: the team (e.g. secretaries) writes notes here. Each
// note shows who wrote it and when; pinned notes stay at the top.

type Note = { id: string; body: string; pinned: boolean; author: string; createdAt: string; updatedAt: string; canEdit: boolean };

async function call(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d?.error ?? "Something went wrong. Please try again."), { code: d?.code });
  return d as { notes: Note[] };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export default function MatterNotes({ matterId }: { matterId: string }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null); // "new" or a note id
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [q, setQ] = useState("");
  const base = `/api/matters/${matterId}/notes`;

  useEffect(() => {
    let live = true;
    call(base)
      .then((d) => live && setNotes(d.notes))
      .catch((e: Error & { code?: string }) => {
        if (!live) return;
        if (e.code === "setup_required") setSetup(true);
        else setError(e.message);
        setNotes([]);
      });
    return () => {
      live = false;
    };
  }, [base]);

  async function run(key: string, url: string, init: RequestInit, after?: () => void) {
    setBusy(key);
    setError(null);
    try {
      const d = await call(url, { headers: { "Content-Type": "application/json" }, ...init });
      setNotes(d.notes);
      after?.();
    } catch (e) {
      const err = e as Error & { code?: string };
      if (err.code === "setup_required") setSetup(true);
      else setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  const add = () => draft.trim() && run("new", base, { method: "POST", body: JSON.stringify({ body: draft }) }, () => setDraft(""));
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (notes ?? []).filter((n) => words.every((w) => `${n.body} ${n.author}`.toLowerCase().includes(w)));

  return (
    <div className="max-w-[900px]">
      {setup && <div className="mb-4 rounded-xl bg-card-alt px-4 py-3 text-[13.5px]">Notes need a one-time database update. Run <b>supabase/migrations/0090_matter_notes.sql</b> in the Supabase SQL editor, then refresh.</div>}

      <div className="rounded-2xl border border-line bg-white p-4 mb-5">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void add();
            }
          }}
          placeholder="Write a note for this matter… (calls, messages, reminders for the team)"
          rows={3}
          className="w-full resize-y bg-card-alt rounded-xl px-4 py-3 text-[14px] outline-none placeholder:text-muted"
        />
        <div className="flex items-center justify-between mt-2">
          <span className="text-[12px] text-muted">Everyone on the team can see notes. Ctrl / ⌘ + Enter to add.</span>
          <button onClick={() => void add()} disabled={!draft.trim() || busy === "new" || setup} className="bg-btn hover:bg-btn-hover disabled:opacity-40 px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2">
            {busy === "new" && <Loader2 size={14} className="animate-spin" />} Add note
          </button>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-3 text-[13.5px]">{error}</div>}

      {notes && notes.length > 3 && (
        <div className="flex items-center gap-2 bg-white border border-line rounded-full px-3 py-1.5 mb-3 max-w-[360px]">
          <Search size={14} className="text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="flex-1 min-w-0 bg-transparent outline-none text-[13.5px]" />
        </div>
      )}

      {notes === null ? (
        <div className="text-[13.5px] text-muted flex items-center gap-2 py-4">
          <Loader2 size={14} className="animate-spin" /> Loading notes…
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-line py-10 flex flex-col items-center text-center gap-2">
          <StickyNote size={20} strokeWidth={1.5} className="text-muted" />
          <div className="text-[13.5px] text-muted">{notes.length ? "No notes match." : "No notes yet. Write the first one above."}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {shown.map((n) => (
            <div key={n.id} className={`rounded-2xl border bg-white p-4 ${n.pinned ? "border-[#F2C98A] bg-[#FFFBF3]" : "border-line"}`}>
              <div className="flex items-center gap-2.5 mb-2">
                <span className="w-7 h-7 rounded-full bg-card-alt text-[11px] font-semibold flex items-center justify-center flex-shrink-0">{initialsFor(n.author, null)}</span>
                <span className="text-[13.5px] font-semibold">{n.author}</span>
                <span className="text-[12px] text-muted">
                  {when(n.createdAt)}
                  {n.updatedAt && new Date(n.updatedAt).getTime() - new Date(n.createdAt).getTime() > 60000 ? " · edited" : ""}
                </span>
                {n.pinned && <span className="text-[11px] font-semibold uppercase tracking-wide text-[#B45309]">Pinned</span>}
                <span className="ml-auto flex items-center gap-0.5">
                  <button
                    onClick={() => void run(n.id, `${base}/${n.id}`, { method: "PATCH", body: JSON.stringify({ pinned: !n.pinned }) })}
                    disabled={busy === n.id}
                    title={n.pinned ? "Unpin" : "Pin to the top"}
                    aria-label={n.pinned ? "Unpin note" : "Pin note"}
                    className="w-7 h-7 rounded-full hover:bg-chip flex items-center justify-center text-muted hover:text-ink"
                  >
                    {n.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                  </button>
                  {n.canEdit && (
                    <>
                      <button onClick={() => setEditing({ id: n.id, body: n.body })} title="Edit" aria-label="Edit note" className="w-7 h-7 rounded-full hover:bg-chip flex items-center justify-center text-muted hover:text-ink">
                        <Pencil size={13} />
                      </button>
                      <button
                        onClick={() => confirm("Delete this note? This can't be undone.") && void run(n.id, `${base}/${n.id}`, { method: "DELETE" })}
                        disabled={busy === n.id}
                        title="Delete"
                        aria-label="Delete note"
                        className="w-7 h-7 rounded-full hover:bg-chip flex items-center justify-center text-muted hover:text-[#B42318]"
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </span>
              </div>
              {editing?.id === n.id ? (
                <div>
                  <textarea autoFocus value={editing.body} onChange={(e) => setEditing({ id: n.id, body: e.target.value })} rows={4} className="w-full resize-y bg-card-alt rounded-xl px-4 py-3 text-[14px] outline-none" />
                  <div className="flex justify-end gap-2 mt-2">
                    <button onClick={() => setEditing(null)} className="px-3.5 py-1.5 rounded-full hover:bg-chip text-[13px] font-medium">
                      Cancel
                    </button>
                    <button
                      onClick={() => void run(n.id, `${base}/${n.id}`, { method: "PATCH", body: JSON.stringify({ body: editing.body }) }, () => setEditing(null))}
                      disabled={!editing.body.trim() || busy === n.id}
                      className="bg-btn hover:bg-btn-hover disabled:opacity-40 px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5"
                    >
                      {busy === n.id && <Loader2 size={13} className="animate-spin" />} Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-[14px] whitespace-pre-wrap break-words leading-relaxed">{n.body}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
