"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Phone, Plus, Check, ArrowUpRight, Loader2 } from "lucide-react";
import type { DashData } from "./types";
import { WidgetModal, MatterSelect, useParties, field, label, ymdLocal, hmLocal, fmtWhen, fmtDue } from "./widgetForms";

// Dashboard → Return phone calls: the call backs logged in Communications
// (Phone logs). Each one: who to call (name and number), the matter and the
// person's part in it, the message, who calls back, how urgent, when they
// called and by when to call back. Ticking "Returned" finishes its task and, on
// a matter, writes the returned call in the matter's Notes.

type Call = {
  id: string;
  contactName: string;
  contactPhone: string;
  matter: { id: string; number: string | null; title: string } | null;
  body: string;
  occurredAt: string;
  callbackNeeded: boolean;
  callbackDoneAt: string | null;
  callback: { assignee: string | null; priority: string; dueDate: string | null; dueTime: string | null } | null;
};

const URGENCY: { value: "High" | "Medium" | "Low"; label: string; cls: string }[] = [
  { value: "High", label: "Urgent", cls: "bg-[#FDECEC] text-[#B42318]" },
  { value: "Medium", label: "Normal", cls: "bg-[#FFF1DE] text-[#8A4B14]" },
  { value: "Low", label: "Low", cls: "bg-[#EEF3FB] text-[#2B4C7E]" },
];
const urgencyOf = (p?: string) => URGENCY.find((u) => u.value === p) ?? URGENCY[1];
// "Jane Smith (Seller's attorney)" → name and part
const splitRole = (s: string) => {
  const m = s.match(/^(.*?)\s*\(([^()]+)\)$/);
  return m ? { name: m[1], role: m[2] } : { name: s, role: "" };
};

export default function CallbacksWidget({ d }: { d: DashData }) {
  const [items, setItems] = useState<Call[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const [now, setNow] = useState(0); // when the list was last loaded (late = deadline before this)
  const load = useCallback(() => {
    fetch("/api/communications?view=calls")
      .then(async (r) => {
        const x = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(x.error ?? "Couldn't load the calls.");
        setItems((x.items ?? []) as Call[]);
        setNow(Date.now());
        setError(null);
      })
      .catch((e: Error) => {
        setError(e.message);
        setItems([]);
      });
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 2 * 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function returned(c: Call, done: boolean) {
    setItems((l) => (l ?? []).map((x) => (x.id === c.id ? { ...x, callbackDoneAt: done ? new Date().toISOString() : null } : x)));
    const r = await fetch(`/api/communications/${c.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ calledBack: done }) }).catch(() => null);
    if (!r || !r.ok) {
      setError("That couldn't be saved. Please try again.");
      load();
    }
  }

  const me = (d.meEmail ?? "").toLowerCase();
  const nameOf = (email: string | null) => {
    if (!email) return "Anyone";
    const m = d.teamMembers.find((x) => x.email.toLowerCase() === email.toLowerCase());
    return (m?.fullName || email).split(/[\s@]/)[0];
  };
  const dueKey = (c: Call) => `${c.callback?.dueDate ?? "9999-12-31"}T${c.callback?.dueTime ?? "23:59"}`;
  const isLate = (c: Call) => !!c.callback?.dueDate && Date.parse(`${c.callback.dueDate}T${c.callback.dueTime ?? "23:59"}:00`) < now;
  const all = (items ?? []).filter((c) => c.callbackNeeded);
  const open = all.filter((c) => !c.callbackDoneAt && (!mineOnly || (c.callback?.assignee ?? "").toLowerCase() === me)).sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
  const today = ymdLocal(now ? new Date(now) : new Date(0));
  const doneToday = all.filter((c) => c.callbackDoneAt && ymdLocal(new Date(c.callbackDoneAt)) === today);

  const row = (c: Call) => {
    const done = !!c.callbackDoneAt;
    const u = urgencyOf(c.callback?.priority);
    const who = splitRole(c.contactName);
    return (
      <div key={c.id} className="flex items-start gap-2.5 px-2 py-2 rounded-xl hover:bg-[#F3F2F0]">
        <label className="mt-0.5 flex flex-col items-center gap-0.5 cursor-pointer flex-shrink-0" title={done ? "Returned: click to undo" : "Mark the call as returned"}>
          <input type="checkbox" checked={done} onChange={(e) => void returned(c, e.target.checked)} className="sr-only" />
          <span className={`w-[18px] h-[18px] rounded-md border flex items-center justify-center ${done ? "bg-[#2F9E5A] border-[#2F9E5A] text-white" : "border-[#C9C6BF] bg-white hover:border-[#2F9E5A]"}`}>{done && <Check size={11} strokeWidth={3} />}</span>
          <span className="text-[9.5px] text-muted">Returned</span>
        </label>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={`text-[13.5px] font-semibold truncate ${done ? "line-through text-muted" : ""}`}>{who.name || c.contactPhone || "Unknown caller"}</span>
            {who.role && <span className="text-[11px] bg-[#E1E7F4] rounded-md px-1.5 py-px flex-shrink-0">{who.role}</span>}
            {!done && <span className={`text-[10.5px] font-semibold rounded-md px-1.5 py-px flex-shrink-0 ${u.cls}`}>{u.label}</span>}
          </span>
          <span className="block text-[12px] text-muted truncate">
            {c.contactPhone && (
              <a href={`tel:${c.contactPhone.replace(/[^\d+]/g, "")}`} className="text-ink hover:underline">
                {c.contactPhone}
              </a>
            )}
            {c.contactPhone && c.matter ? " · " : ""}
            {c.matter && (
              <Link href={`/dashboard/matters/${c.matter.id}`} className="hover:underline">
                {c.matter.number ?? c.matter.title}
              </Link>
            )}
          </span>
          {c.body && <span className="block text-[12.5px] line-clamp-2">“{c.body}”</span>}
          <span className="block text-[11.5px] text-muted">
            {nameOf(c.callback?.assignee ?? null)} · called {fmtWhen(c.occurredAt)}
            {c.callback?.dueDate && !done && (
              <span className={isLate(c) ? "text-[#B42318] font-medium" : ""}> · call back by {fmtDue(c.callback.dueDate, c.callback.dueTime)}</span>
            )}
            {done && c.callbackDoneAt && <span className="text-[#1F7A4D]"> · returned {fmtWhen(c.callbackDoneAt)}</span>}
          </span>
        </span>
      </div>
    );
  };

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex items-center gap-2 mb-1">
        <div className="text-[22px] leading-tight font-display font-semibold flex-1">{items ? (open.length ? `${open.length} to call back` : "All calls returned") : "…"}</div>
        <button onClick={() => setAdding(true)} className="flex items-center gap-1 px-3 py-1 rounded-full text-[12.5px] font-medium bg-white border border-[#E5E3DF] hover:bg-[#F3F2F0]">
          <Plus size={13} /> Log a call
        </button>
      </div>
      <div className="flex items-center gap-3 text-[12px] text-muted mb-1">
        <button onClick={() => setMineOnly((v) => !v)} className={`px-2 py-0.5 rounded-full border ${mineOnly ? "bg-ink text-white border-ink" : "bg-white border-[#E5E3DF]"}`}>
          Mine only
        </button>
        {doneToday.length > 0 && <span>{doneToday.length} returned today</span>}
      </div>
      {error && <div className="text-[12.5px] text-[#B42318] mb-1">{error}</div>}
      {!items ? (
        <div className="text-[13px] text-muted m-auto">Loading…</div>
      ) : (
        <div className="flex flex-col min-h-0 flex-1 overflow-y-auto -mx-1">
          {open.map(row)}
          {!open.length && <div className="text-[13px] text-muted px-2 py-3">Nobody is waiting for a call back. Use Log a call when a message comes in.</div>}
          {doneToday.length > 0 && <div className="px-2 pt-2 pb-1 font-mono text-[10.5px] uppercase tracking-wider text-muted">Returned today · {doneToday.length}</div>}
          {doneToday.map(row)}
        </div>
      )}
      <Link href="/dashboard/communications?view=calls" className="mt-2 text-[12.5px] font-medium text-muted hover:text-ink flex items-center gap-1 self-start">
        Phone logs <ArrowUpRight size={12} />
      </Link>
      {adding && (
        <LogCall
          d={d}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            load();
          }}
        />
      )}
    </div>
  );
}

// The call back form (Communications → Phone logs makes the same record).
function LogCall({ d, onClose, onSaved }: { d: DashData; onClose: () => void; onSaved: () => void }) {
  const now = new Date();
  const soon = new Date(now.getTime() + 2 * 3600_000);
  const [matterId, setMatterId] = useState("");
  const parties = useParties(matterId);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [assignee, setAssignee] = useState(d.meEmail ?? "");
  const [urgency, setUrgency] = useState<"High" | "Medium" | "Low">("Medium");
  const [callDate, setCallDate] = useState(ymdLocal(now));
  const [callTime, setCallTime] = useState(hmLocal(now));
  const [dueDate, setDueDate] = useState(ymdLocal(soon));
  const [dueTime, setDueTime] = useState(hmLocal(soon));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim() && !phone.trim()) return setError("Add who called: a name or a phone number.");
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "call",
          direction: "in",
          contactName: role.trim() ? `${name.trim()} (${role.trim()})` : name.trim(),
          contactPhone: phone.trim(),
          matterId: matterId || null,
          subject: "Call back",
          body: message.trim(),
          occurredAt: new Date(`${callDate}T${callTime || "00:00"}:00`).toISOString(),
          callback: { needed: true, assignee: assignee || null, priority: urgency, dueDate, dueTime: dueTime || null },
        }),
      });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "The call couldn't be saved.");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <WidgetModal title="Return phone call" onClose={onClose}>
      <label className={label}>Matter</label>
      <div className="mb-3">
        <MatterSelect matters={d.matters} value={matterId} onChange={setMatterId} />
      </div>
      {parties.length > 0 && (
        <>
          <label className={label}>Who called (from the matter)</label>
          <select
            value=""
            onChange={(e) => {
              const p = parties[Number(e.target.value)];
              if (!p) return;
              setName(p.name);
              setRole(p.role);
              if (p.phone) setPhone(p.phone);
            }}
            className={`${field} mb-3`}
          >
            <option value="">Pick a party, or type below…</option>
            {parties.map((p, i) => (
              <option key={i} value={i}>
                {p.name} · {p.role}
                {p.phone ? ` · ${p.phone}` : ""}
              </option>
            ))}
          </select>
        </>
      )}
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className={label}>Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className={field} placeholder="Who to call back" />
        </div>
        <div>
          <label className={label}>Phone</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className={field} placeholder="(201) 555-0100" inputMode="tel" />
        </div>
        <div className="col-span-2">
          <label className={label}>Their part in the matter (optional)</label>
          <input value={role} onChange={(e) => setRole(e.target.value)} className={field} placeholder="e.g. Seller's attorney, Buyer, Lender" />
        </div>
      </div>
      <label className={label}>Message</label>
      <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} className={`${field} mb-3 resize-y`} placeholder="What did they call about?" />
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className={label}>Who calls back</label>
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={field}>
            <option value="">Anyone</option>
            {d.teamMembers.map((m) => (
              <option key={m.id} value={m.email}>
                {m.fullName || m.email}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Urgency</label>
          <div className="flex gap-1.5">
            {URGENCY.map((u) => (
              <button key={u.value} type="button" onClick={() => setUrgency(u.value)} className={`flex-1 px-2 py-2 rounded-xl text-[13px] font-medium border ${urgency === u.value ? `${u.cls} border-transparent ring-1 ring-ink/20` : "bg-white border-line"}`}>
                {u.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className={label}>They called on</label>
          <div className="grid grid-cols-[1fr_110px] gap-1.5">
            <input type="date" value={callDate} onChange={(e) => setCallDate(e.target.value)} className={field} />
            <input type="time" value={callTime} onChange={(e) => setCallTime(e.target.value)} className={field} />
          </div>
        </div>
        <div>
          <label className={label}>Call back by</label>
          <div className="grid grid-cols-[1fr_110px] gap-1.5">
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={field} />
            <input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} className={field} />
          </div>
        </div>
      </div>
      <p className="text-[12px] text-muted mb-4">The person who calls back gets it as a task. When it&apos;s ticked Returned, the call is written in the matter&apos;s Notes.</p>
      {error && <div className="mb-3 rounded-xl bg-[#FDECEC] text-[#B42318] px-3.5 py-2 text-[13px]">{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="px-4 py-2 rounded-full text-[13.5px] font-medium text-muted hover:text-ink">
          Cancel
        </button>
        <button onClick={() => void save()} disabled={busy} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Phone size={13} />} Save call back
        </button>
      </div>
    </WidgetModal>
  );
}
