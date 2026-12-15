"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, X, ExternalLink, Search, Briefcase, Paperclip } from "lucide-react";
import ClickAway from "@/components/ClickAway";
import { numberOf } from "@/components/NewMatterModal";
import { matterTag } from "@/lib/mail/matterTag";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import { todayYmd, type TaskPriority, type TaskAttachment } from "@/components/NewTaskModal";
import SelectBox from "@/components/SelectBox";
import AssigneeMultiPicker from "@/components/tasks/AssigneeMultiPicker";
import type { MailMessage, MailProvider, MailSummary } from "@/lib/mail/types";

const LAST_BOARD_KEY = "lawpower.triage.lastBoard";
const MAX_BODY = 20000; // characters of email text copied into the task

// Readable plain text from an email's HTML (runs in the browser only).
export function htmlToText(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, head").forEach((n) => n.remove());
  doc.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
  doc.querySelectorAll("p, div, tr, li, h1, h2, h3, h4, blockquote").forEach((n) => n.append("\n"));
  return (doc.body.textContent ?? "").replace(/ /g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function emailHeader(email: MailSummary) {
  return `From: ${email.from}${email.fromEmail && email.fromEmail !== email.from ? ` <${email.fromEmail}>` : ""}\nReceived: ${new Date(email.date).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  })}\nSubject: ${email.subject || "(no subject)"}`;
}

// "Turn into task": a task made from an email (title, assignee, board, priority,
// due date, the email's text), used by the Task Folder and the Inbox.
export default function CreateTaskFromEmail({
  email,
  provider,
  members,
  boards,
  onClose,
  onCreate,
}: {
  email: MailSummary;
  provider: MailProvider;
  members: { id: string; email: string; fullName?: string | null }[];
  boards: { id: string; name: string }[];
  onClose: () => void;
  onCreate: (task: Parameters<ReturnType<typeof useWorkspaceData>["addTask"]>[0], boardId: string | null) => void;
}) {
  const { generalName, meEmail, matters, refreshMatters } = useWorkspaceData();
  // The matter the task is for: the one the email is filed to, else a matter
  // number in the subject; can be changed or left empty.
  const [matterId, setMatterId] = useState<string | null>(() => {
    if (email.matter?.id) return email.matter.id;
    const byNumber = new Map(matters.map((m) => [numberOf(m) ?? "", m] as const).filter(([n]) => n));
    return matterTag(email.subject ?? "", byNumber)?.id ?? null;
  });
  const [matterOpen, setMatterOpen] = useState(false);
  const [matterQ, setMatterQ] = useState("");
  const matter = matters.find((m) => m.id === matterId) ?? null;
  const matterList = matters
    .filter((m) => !["Closed", "Not proceeding"].includes(m.status) || m.id === matterId)
    .filter((m) => !matterQ.trim() || matterQ.toLowerCase().split(/\s+/).every((w) => `${numberOf(m) ?? ""} ${m.title}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.matterSeq ?? 0) - (a.matterSeq ?? 0))
    .slice(0, 50);
  function pickMatter(id: string | null) {
    setMatterId(id);
    setMatterOpen(false);
    setMatterQ("");
    // A board named like the matter's type (REP, RES…) is the likely board.
    const m = matters.find((x) => x.id === id);
    const code = (m ? m.matterCode ?? numberOf(m)?.split("-")[0] ?? "" : "").toUpperCase();
    const b = code ? boards.find((x) => x.name.trim().toUpperCase() === code) : null;
    if (b) setBoard(b.id);
  }
  // What the assigner expects, separate from the email itself.
  const [instructions, setInstructions] = useState("");
  const [title, setTitle] = useState(email.subject?.trim() || `Email from ${email.from || email.fromEmail}`);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [board, setBoard] = useState<string>(() => {
    try {
      const b = window.localStorage.getItem(LAST_BOARD_KEY);
      return b && (b === "general" || boards.some((x) => x.id === b)) ? b : "general";
    } catch {
      return "general";
    }
  });
  const [due, setDue] = useState(todayYmd());
  const [dueTime, setDueTime] = useState(""); // optional time on the due date
  const [priority, setPriority] = useState<TaskPriority>("Medium");
  const [link, setLink] = useState<string | null>(null);
  const [notes, setNotes] = useState(`${emailHeader(email)}\n\n${email.snippet}`);
  const notesEdited = useRef(false); // has the person typed in the notes yet?
  const [bodyState, setBodyState] = useState<"loading" | "full" | "preview">("loading");
  // The email's attachments: saved to the matter's Documents and attached to the task,
  // so the person it goes to can open them (they can't open the email in your mailbox).
  const [files, setFiles] = useState<{ name: string; size: number }[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The full email (text + a link back to it in Outlook / Gmail) for the task notes.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/mail/messages/${encodeURIComponent(email.id)}?provider=${provider}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { message?: MailMessage } | null) => {
        if (cancelled) return;
        const msg = d?.message;
        if (msg?.webLink) setLink(msg.webLink);
        const atts = (msg?.attachments ?? []).map((a) => ({ name: a.name, size: a.size }));
        setFiles(atts);
        setPicked(new Set(atts.map((_, i) => i)));
        const body = (msg?.text?.trim() || (msg?.html ? htmlToText(msg.html) : "")).slice(0, MAX_BODY);
        if (!body) return setBodyState("preview");
        setBodyState("full");
        // Don't overwrite anything the person has already typed.
        if (!notesEdited.current) setNotes(`${emailHeader(email)}\n\n${body}`);
      })
      .catch(() => !cancelled && setBodyState("preview"));
    return () => {
      cancelled = true;
    };
  }, [email, provider]);

  async function create() {
    if (!title.trim() || busy) return;
    const boardId = board === "general" ? null : board;
    let attachments: TaskAttachment[] = [];
    if (picked.size) {
      if (!matterId) return setProblem("Pick the matter first: the attachments are saved to its Documents so the assignee can open them. Or untick them.");
      setBusy(true);
      setProblem(null);
      try {
        const res = await fetch(`/api/mail/messages/${encodeURIComponent(email.id)}/attachments/save`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider, matterId, picks: [...picked].map((index) => ({ index, name: files[index]?.name ?? "" })) }),
        });
        const d = (await res.json().catch(() => ({}))) as { docs?: TaskAttachment[]; skipped?: { name: string; why: string }[]; error?: string };
        if (!res.ok) throw new Error(d.error ?? "The attachments couldn't be saved.");
        attachments = d.docs ?? [];
        if (d.skipped?.length && !attachments.length) throw new Error(`The attachments couldn't be saved: ${d.skipped.map((x) => `${x.name} (${x.why})`).join("; ")}.`);
      } catch (e) {
        setBusy(false);
        return setProblem(`${(e as Error).message} Untick the attachments to create the task without them.`);
      }
      setBusy(false);
    }
    try {
      window.localStorage.setItem(LAST_BOARD_KEY, board);
    } catch {
      // not remembered
    }
    onCreate(
      {
        id: crypto.randomUUID(),
        title: title.trim().slice(0, 200),
        description: `${notes.trim()}${link ? `\n\nOpen email: ${link}` : ""}`,
        status: "todo",
        priority,
        // One person: theirs now. Several: offered to all, the first to accept takes it.
        assignee: assignees.length === 1 ? assignees[0] : null,
        offeredTo: assignees.length > 1 ? assignees : [],
        instructions: instructions.trim().slice(0, 5000),
        assignedBy: assignees.length ? meEmail : null,
        dueDate: due || null,
        ...(due && dueTime ? { dueTime } : {}),
        comments: [],
        boardId,
        matterId,
        ...(attachments.length ? { attachments } : {}),
      },
      boardId
    );
  }

  const field = "w-full bg-white border border-line rounded-xl px-3.5 py-2.5 text-[14px] outline-none focus:border-ink";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-cream rounded-3xl w-full max-w-[720px] xl:max-w-[820px] max-h-[calc(100dvh-2rem)] overflow-y-auto p-6">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-[19px] font-semibold">Create task from email</h2>
            <p className="text-[13px] text-muted">The email stays in your mailbox; the task goes to your team&apos;s board and, if you pick one, to the matter.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>

        <label className="block text-[12.5px] font-medium text-muted mb-1">Task</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={`${field} mb-3`} autoFocus />

        <label className="block text-[12.5px] font-medium text-muted mb-1">Matter</label>
        <div className="relative mb-3">
          <button
            type="button"
            onClick={() => {
              if (!matterOpen) refreshMatters();
              setMatterOpen((o) => !o);
            }}
            className={`${field} flex items-center gap-2 text-left`}
          >
            <Briefcase size={14} className="text-muted flex-shrink-0" />
            {matter ? (
              <span className="flex-1 min-w-0 truncate">
                <span className="font-semibold">{numberOf(matter) ?? ""}</span> <span className="text-muted">{matter.title}</span>
              </span>
            ) : (
              <span className="flex-1 text-muted-light">No matter (pick one to put the task on it)</span>
            )}
            {matter && (
              <span
                role="button"
                tabIndex={0}
                aria-label="Close"
                onClick={(e) => {
                  e.stopPropagation();
                  pickMatter(null);
                }}
                className="w-5 h-5 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-[#E7E5E1]"
              >
                <X size={12} />
              </span>
            )}
          </button>
          {matterOpen && (
            <>
              <ClickAway onClose={() => setMatterOpen(false)} />
              {/* Above the click-away layer (z-40), so a click picks the matter instead of closing the list. */}
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 bg-white border border-line rounded-2xl p-1.5">
                <div className="flex items-center gap-2 bg-[#F3F2F0] rounded-full px-3 py-1.5 mb-1">
                  <Search size={13} className="text-muted" />
                  <input
                    autoFocus
                    value={matterQ}
                    onChange={(e) => setMatterQ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && matterList[0]) {
                        e.preventDefault();
                        pickMatter(matterList[0].id);
                      }
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        setMatterOpen(false);
                      }
                    }}
                    placeholder="Matter number or name (Enter picks the first)"
                    className="flex-1 bg-transparent outline-none text-[13.5px]"
                  />
                </div>
                <div className="max-h-[240px] overflow-y-auto">
                  {matterList.length === 0 ? (
                    <div className="px-3 py-2.5 text-[13px] text-muted">No matching matters</div>
                  ) : (
                    matterList.map((m) => (
                      <button key={m.id} type="button" onClick={() => pickMatter(m.id)} className={`w-full text-left px-3 py-2 rounded-xl text-[13.5px] ${m.id === matterId ? "bg-[#F3F2F0]" : "hover:bg-[#F3F2F0]"}`}>
                        <span className="font-semibold">{numberOf(m) ?? ""}</span> <span className="text-muted">{m.title}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="block text-[12.5px] font-medium text-muted mb-1">Assign to</label>
            <AssigneeMultiPicker members={members} value={assignees} onChange={setAssignees} />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-muted mb-1">Board</label>
            <SelectBox label="Board" value={board} onChange={(v) => setBoard(v)}>
              <option value="general">{generalName}</option>
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectBox>
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-muted mb-1">Due date and time</label>
            <div className="grid grid-cols-[minmax(0,1fr)_130px] gap-2">
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" className={`${field} min-w-0`} />
              <input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} disabled={!due} aria-label="Due time (optional)" className={`${field} min-w-0 disabled:opacity-50`} />
            </div>
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-muted mb-1">Priority</label>
            <SelectBox label="Priority" value={priority} onChange={(v) => setPriority(v as TaskPriority)}>
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </SelectBox>
          </div>
        </div>

        <label className="block text-[12.5px] font-medium text-muted mb-1">Instructions for the assignee</label>
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          rows={3}
          maxLength={5000}
          placeholder="What exactly should they do? e.g. Call the seller's attorney and confirm the new closing date, then update the key dates."
          className={`${field} mb-3 resize-y`}
        />

        <label className="block text-[12.5px] font-medium text-muted mb-1">Notes (the email)</label>
        <textarea
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            notesEdited.current = true;
          }}
          rows={12}
          className={`${field} resize-y mb-1 leading-relaxed`}
        />
        <div className="text-[12px] text-muted mb-5 flex items-center gap-1.5">
          {bodyState === "loading" ? (
            <>
              <Loader2 size={12} className="animate-spin" /> Loading the full email…
            </>
          ) : (
            <>
              <ExternalLink size={12} />
              {bodyState === "full" ? "The full email is in the notes" : "Only the email preview could be loaded"}
              {link ? ", with a link to open it." : "."}
            </>
          )}
        </div>

        {files.length > 0 && (
          <div className="mb-4">
            <label className="block text-[12.5px] font-medium text-muted mb-1">Attachments</label>
            <div className="bg-white border border-line rounded-xl px-3.5 py-2 flex flex-col gap-1.5">
              {files.map((f, i) => (
                <label key={i} className="flex items-center gap-2 text-[13.5px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={picked.has(i)}
                    onChange={(e) =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(i);
                        else n.delete(i);
                        return n;
                      })
                    }
                    className="accent-black"
                  />
                  <Paperclip size={13} className="text-muted flex-shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  <span className="text-[12px] text-muted flex-shrink-0">{f.size >= 1048576 ? `${(f.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`}</span>
                </label>
              ))}
            </div>
            <div className="text-[12px] text-muted mt-1">
              {matter ? `Ticked files are saved to ${numberOf(matter) ?? "the matter"}'s Documents and attached to the task.` : "Pick a matter above to attach these: they're saved to its Documents and attached to the task."}
            </div>
          </div>
        )}
        {problem && <div className="mb-3 rounded-xl bg-[#FDECEC] text-[#B42318] px-3.5 py-2 text-[13px]">{problem}</div>}

        <div className="sticky bottom-0 z-10 -mx-6 -mb-6 mt-2 px-6 py-3 bg-cream border-t border-line flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-full text-[13.5px] font-medium text-muted hover:text-ink">
            Cancel
          </button>
          <button onClick={() => void create()} disabled={!title.trim() || busy} className="flex items-center gap-1.5 bg-btn text-ink px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-btn-hover disabled:opacity-40">
            {busy && <Loader2 size={13} className="animate-spin" />} {busy ? "Saving attachments…" : "Create task"}
          </button>
        </div>
      </div>
    </div>
  );
}
