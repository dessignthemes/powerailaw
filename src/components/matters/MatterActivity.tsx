"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ListChecks, FileText, Clock, Mail, Flag, FolderOpen, CalendarClock, CheckCircle2, Check, X, Undo2, Settings2, Receipt } from "lucide-react";
import MatterTime from "@/components/matters/MatterTime";
import MemberAvatar from "@/components/MemberAvatar";
import { frameOuter, frameInner, frameTitle } from "@/lib/ui";
import { BILLABLE_KINDS, hoursText, type ActivityTimes, type TimeSuggestion } from "@/lib/time/activityTime";

// A matter's Activities tab: what everyone in the firm did on it, newest first.
// The same items as the Dashboard's Recent activity widget: clicking one there
// opens it here (highlighted). Billable activity also carries suggested time
// (firm's standard times): approved, it goes into Time Tracking for the person
// who did the work, ready to bill.

export type ActivityItem = {
  id: string;
  at: string;
  kind: "task" | "step" | "document" | "time" | "email" | "status" | "matter" | "keydates" | "invoice";
  verb: string;
  subject: string;
  actorId: string | null;
  actorEmail: string | null;
  matterId: string | null;
  matterNumber: string | null;
  matterTitle: string | null;
  taskId: string | null;
  documentId: string | null;
};

export const ACTIVITY_ICON = { task: ListChecks, step: CheckCircle2, document: FileText, time: Clock, email: Mail, status: Flag, matter: FolderOpen, keydates: CalendarClock, invoice: Receipt };
export const whenText = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric", hour: "numeric", minute: "2-digit" });

type TimeState = { suggestions: TimeSuggestion[] | null; times: ActivityTimes; canEditTimes: boolean; setupRequired: boolean };

const pill = "flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-medium transition-colors disabled:opacity-50";

export default function MatterActivity({ matterId, highlight, onOpen }: { matterId: string; highlight?: string | null; onOpen?: (i: ActivityItem) => void }) {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState<TimeState | null>(null);
  const [timeError, setTimeError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [timesOpen, setTimesOpen] = useState(false);
  const [timeKey, setTimeKey] = useState(0); // refreshes the matter's time list after an approval
  const marked = useRef<HTMLDivElement | null>(null);

  const loadTime = useCallback(async () => {
    const r = await fetch(`/api/time-suggestions?matter=${matterId}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d?.error ?? "The suggested time couldn't be loaded.");
    setTime(d as TimeState);
  }, [matterId]);

  useEffect(() => {
    let live = true;
    fetch(`/api/activity?matter=${matterId}&limit=200`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error ?? "The activity couldn't be loaded.");
        return (d.items ?? []) as ActivityItem[];
      })
      .then((x) => live && setItems(x))
      .catch((e: Error) => live && setError(e.message));
    fetch(`/api/time-suggestions?matter=${matterId}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error ?? "The suggested time couldn't be loaded.");
        return d as TimeState;
      })
      .then((t) => live && setTime(t))
      .catch((e: Error) => live && setTimeError(e.message));
    return () => {
      live = false;
    };
  }, [matterId]);
  useEffect(() => {
    if (items && highlight) marked.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [items, highlight]);

  async function act(body: Record<string, unknown>, key: string) {
    setBusy(key);
    setTimeError(null);
    try {
      const r = await fetch("/api/time-suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? "That couldn't be saved. Please try again.");
      await loadTime();
      setTimeKey((k) => k + 1);
    } catch (e) {
      setTimeError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const sugs = time?.suggestions ?? [];
  const byLead = new Map(sugs.map((s) => [s.activityKey, s]));
  const waiting = sugs.filter((s) => s.status === "pending");
  const approvable = waiting.filter((s) => s.canDecide && s.minutes > 0);
  const sum = (xs: TimeSuggestion[]) => xs.reduce((n, s) => n + s.minutes, 0);
  const logged = sugs.filter((s) => s.status === "approved");

  return (
    <>
    <MatterTime matterId={matterId} refreshKey={timeKey} />
    <div className={frameOuter}>
      <div className="px-3 pt-2.5 pb-2.5 flex items-center gap-3 flex-wrap">
        <span className={frameTitle}>Activities{items ? ` · ${items.length}` : ""}</span>
        {time && !time.setupRequired && (
          <span className="ml-auto flex items-center gap-2 flex-wrap">
            <span className="text-[12.5px] text-muted">
              {hoursText(sum(waiting))} waiting · {hoursText(sum(logged))} logged
            </span>
            {approvable.length > 0 && (
              <button onClick={() => void act({ action: "approveAll", matterId }, "all")} disabled={!!busy} className={`${pill} bg-btn hover:bg-btn-hover`}>
                {busy === "all" ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Approve all ({approvable.length})
              </button>
            )}
            {time.canEditTimes && (
              <button onClick={() => setTimesOpen(true)} className={`${pill} bg-chip hover:bg-btn`}>
                <Settings2 size={12} /> Standard times
              </button>
            )}
          </span>
        )}
      </div>
      {time?.setupRequired && (
        <div className="mx-3 mb-2.5 rounded-xl bg-[#FFF4E5] text-[#8A4B14] px-3.5 py-2 text-[12.5px]">
          Time from activities needs a one-time database update: run <b>supabase/migrations/0079_activity_time.sql</b> in the Supabase SQL editor, then refresh.
        </div>
      )}
      {timeError && <div className="mx-3 mb-2.5 rounded-xl bg-[#FDECEC] text-[#B42318] px-3.5 py-2 text-[12.5px]">{timeError}</div>}
      <div className={`${frameInner} p-2`}>
        {error ? (
          <div className="p-6 text-center text-[13.5px] text-[#B42318]">{error}</div>
        ) : !items ? (
          <div className="p-8 text-center text-[13.5px] text-muted flex items-center justify-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Loading activity…
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-[13.5px] text-muted">Nothing has happened on this matter yet.</div>
        ) : (
          <div className="flex flex-col">
            {items.map((i) => {
              const Icon = ACTIVITY_ICON[i.kind];
              const on = i.id === highlight;
              const s = byLead.get(i.id);
              return (
                <div
                  key={i.id}
                  ref={on ? marked : undefined}
                  onClick={() => onOpen?.(i)}
                  className={`flex items-center gap-3 px-3 py-2 rounded-xl ${onOpen ? "cursor-pointer" : ""} ${on ? "bg-[#FFF4E5] ring-1 ring-[#F6D4A6]" : "hover:bg-[#F3F2F0]"}`}
                >
                  <span className="w-7 h-7 rounded-full bg-[#F3F2F0] flex items-center justify-center flex-shrink-0">
                    <Icon size={14} strokeWidth={1.75} className="text-muted" />
                  </span>
                  <span className="flex-1 min-w-0 text-[13.5px] truncate">
                    <span className="text-muted">{i.verb}</span> {i.subject && <span className="font-medium">{i.subject}</span>}
                    {s && s.activityIds.length > 1 && <span className="text-muted"> · with {s.activityIds.length - 1} more, timed together</span>}
                  </span>
                  {s && <TimeChip key={`${s.id}:${s.minutes}:${s.status}`} s={s} busy={busy === s.id} onAct={(body) => void act({ ...body, id: s.id }, s.id)} />}
                  <span className="text-[12px] text-muted flex-shrink-0">{whenText(i.at)}</span>
                  {i.actorId ? <MemberAvatar userId={i.actorId} label="By" /> : <span className="w-6" />}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {timesOpen && time && (
        <StandardTimes
          times={time.times}
          onClose={() => setTimesOpen(false)}
          onSaved={() => {
            setTimesOpen(false);
            void loadTime();
          }}
        />
      )}
    </div>
    </>
  );
}

// The suggested time on an activity: waiting (edit, approve, not billable), logged, or not billed.
function TimeChip({ s, busy, onAct }: { s: TimeSuggestion; busy: boolean; onAct: (body: Record<string, unknown>) => void }) {
  const [hours, setHours] = useState((s.minutes / 60).toFixed(1));
  const minutes = Math.round(Number(hours) * 60);
  const valid = Number.isFinite(minutes) && minutes >= 1 && minutes <= 1440;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (s.status === "approved")
    return (
      <span onClick={stop} className="flex items-center gap-1.5 flex-shrink-0 cursor-default">
        <span className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-medium bg-[#E7F6EE] text-[#155C3A]" title={s.description}>
          <Check size={12} /> {hoursText(s.minutes)} logged
        </span>
        {s.canDecide && (
          <button onClick={() => confirm("Take this time back out of Time Tracking?") && onAct({ action: "reopen" })} disabled={busy} className="text-muted hover:text-ink" title="Undo" aria-label="Undo">
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Undo2 size={13} />}
          </button>
        )}
      </span>
    );
  if (s.status === "dismissed")
    return (
      <span onClick={stop} className="flex items-center gap-1.5 flex-shrink-0 cursor-default">
        <span className="px-2.5 py-1 rounded-full text-[12px] text-muted bg-[#F3F2F0]">Not billed</span>
        {s.canDecide && (
          <button onClick={() => onAct({ action: "reopen" })} disabled={busy} className="text-muted hover:text-ink" title="Undo" aria-label="Undo">
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Undo2 size={13} />}
          </button>
        )}
      </span>
    );
  if (!s.canDecide)
    return (
      <span onClick={stop} className="px-2.5 py-1 rounded-full text-[12px] text-[#8A4B14] bg-[#FFF4E5] flex-shrink-0 cursor-default" title={s.description}>
        {hoursText(s.minutes)} waiting for approval
      </span>
    );
  return (
    <span onClick={stop} className="flex items-center gap-1 flex-shrink-0 cursor-default rounded-full bg-[#FFF4E5] border border-[#F6D4A6] pl-2 pr-1 py-0.5" title={`Suggested: ${s.description}`}>
      <input
        value={hours}
        onChange={(e) => setHours(e.target.value.replace(/[^\d.]/g, ""))}
        onBlur={() => valid && minutes !== s.minutes && onAct({ action: "set", minutes })}
        onKeyDown={(e) => e.key === "Enter" && valid && onAct({ action: "approve", minutes })}
        inputMode="decimal"
        aria-label="Hours"
        className="w-[38px] bg-white border border-[#F6D4A6] rounded-md px-1 py-0.5 text-[12px] text-right outline-none"
      />
      <span className="text-[12px] text-[#8A4B14] mr-0.5">h</span>
      <button onClick={() => onAct({ action: "approve", minutes })} disabled={busy || !valid} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white hover:bg-[#E7F6EE] text-[12px] font-medium text-[#155C3A] disabled:opacity-50" title="Approve: add to Time Tracking as billable">
        {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Approve
      </button>
      <button onClick={() => onAct({ action: "dismiss" })} disabled={busy} className="w-6 h-6 rounded-full hover:bg-white flex items-center justify-center text-muted hover:text-ink" title="Not billable" aria-label="Not billable">
        <X size={12} />
      </button>
    </span>
  );
}

// Owner / admin: the firm's standard time for each kind of activity.
function StandardTimes({ times, onClose, onSaved }: { times: ActivityTimes; onClose: () => void; onSaved: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(BILLABLE_KINDS.map((k) => [k.kind, (times[k.kind] / 60).toFixed(1)])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setSaving(true);
    setError(null);
    try {
      const out: Record<string, number> = {};
      for (const k of BILLABLE_KINDS) {
        const n = Number(vals[k.kind] || 0);
        if (!Number.isFinite(n) || n < 0 || n > 8) throw new Error(`Check the time for “${k.label}” (0 to 8 hours).`);
        out[k.kind] = Math.round(n * 60);
      }
      const r = await fetch("/api/activity-times", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ times: out }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? "The standard times couldn't be saved.");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Standard times" className="bg-white rounded-[22px] w-full max-w-[560px] max-h-[90vh] overflow-y-auto shadow-[0_0_0_7px_#F3F2F0,0_0_0_8px_#E8E6E2]">
        <div className="flex items-center justify-between px-6 pt-5 pb-1">
          <div className="text-[16px] font-semibold">Standard times</div>
          <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Close">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <p className="px-6 text-[13px] text-muted mb-4">The time suggested for each kind of activity, for the whole firm, in hours. 0 means it isn&apos;t suggested. Each suggestion can still be changed before it&apos;s approved. New times apply to new activity.</p>
        <div className="px-6 flex flex-col gap-2.5">
          {BILLABLE_KINDS.map((k) => (
            <label key={k.kind} className="flex items-center gap-3">
              <span className="flex-1 min-w-0">
                <span className="block text-[13.5px] font-medium">{k.label}</span>
                <span className="block text-[12px] text-muted">{k.hint}</span>
              </span>
              <input
                value={vals[k.kind]}
                onChange={(e) => setVals((v) => ({ ...v, [k.kind]: e.target.value.replace(/[^\d.]/g, "") }))}
                inputMode="decimal"
                className="w-[70px] border border-line rounded-lg px-2.5 py-1.5 text-[13.5px] text-right outline-none focus:border-ink"
              />
              <span className="text-[13px] text-muted w-3">h</span>
            </label>
          ))}
        </div>
        {error && <div className="mx-6 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-[13px] text-red-700">{error}</div>}
        <div className="flex justify-end gap-2 px-6 py-5">
          <button onClick={onClose} disabled={saving} className="bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">Cancel</button>
          <button onClick={() => void save()} disabled={saving} className="bg-btn hover:bg-btn-hover px-5 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-1.5 disabled:opacity-60">
            {saving && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
