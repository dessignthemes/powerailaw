"use client";

import { useEffect, useState } from "react";
import { Clock, Loader2 } from "lucide-react";
import MemberAvatar from "@/components/MemberAvatar";
import { frameOuter, frameInner, frameTitle } from "@/lib/ui";

// Top of a matter's Activities tab: all time logged on the matter (Time Tracking,
// timers, and time approved from activities), with what's billed and what isn't.

type Entry = { id: string; userId: string; date: string; minutes: number; description: string; billable: boolean; rate: number | null; amount: number; invoiceId: string | null; invoiceNumber: string | null };

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const hours = (m: number) => (Math.round((m / 60) * 10) / 10).toFixed(1);
const day = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function MatterTime({ matterId, refreshKey = 0 }: { matterId: string; refreshKey?: number }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/matter-time?matter=${matterId}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error ?? "The matter's time couldn't be loaded.");
        return (d.entries ?? []) as Entry[];
      })
      .then((x) => live && setEntries(x))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [matterId, refreshKey]);

  const list = entries ?? [];
  const sum = (xs: Entry[], f: (e: Entry) => number) => xs.reduce((n, e) => n + f(e), 0);
  const billable = list.filter((e) => e.billable);
  const unbilled = billable.filter((e) => !e.invoiceId);
  const billed = billable.filter((e) => e.invoiceId);
  const shown = all ? list : list.slice(0, 8);

  return (
    <div className={`${frameOuter} mb-5`}>
      <div className="px-3 pt-2.5 pb-2.5 flex items-center gap-3 flex-wrap">
        <span className={frameTitle}>
          <Clock size={13} strokeWidth={1.75} /> Time on this matter{entries ? ` · ${hours(sum(list, (e) => e.minutes))} h` : ""}
        </span>
        {entries && list.length > 0 && (
          <span className="ml-auto text-[12.5px] text-muted">
            Unbilled {hours(sum(unbilled, (e) => e.minutes))} h · <b className="text-ink font-medium">{money(sum(unbilled, (e) => e.amount))}</b> · Billed {money(sum(billed, (e) => e.amount))}
          </span>
        )}
      </div>
      <div className={`${frameInner} p-2`}>
        {error ? (
          <div className="p-4 text-center text-[13px] text-[#B42318]">{error}</div>
        ) : !entries ? (
          <div className="p-5 text-center text-[13px] text-muted flex items-center justify-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Loading time…
          </div>
        ) : list.length === 0 ? (
          <div className="p-5 text-center text-[13px] text-muted">No time logged on this matter yet. Approve suggested time below, or add an entry in Time Tracking and pick this matter.</div>
        ) : (
          <>
            <div className="grid grid-cols-[110px_32px_1fr_60px_90px_100px_110px] gap-3 px-3 py-1.5 text-[11.5px] font-medium text-muted">
              <span>Date</span>
              <span />
              <span>Work</span>
              <span className="text-right">Hours</span>
              <span className="text-right">Rate</span>
              <span className="text-right">Amount</span>
              <span>Billing</span>
            </div>
            {shown.map((e) => (
              <div key={e.id} className="grid grid-cols-[110px_32px_1fr_60px_90px_100px_110px] gap-3 px-3 py-1.5 items-center rounded-xl hover:bg-[#F3F2F0] text-[13px]">
                <span className="text-muted">{day(e.date)}</span>
                <MemberAvatar userId={e.userId} label="By" size={22} />
                <span className="truncate" title={e.description}>{e.description || "Time"}</span>
                <span className="text-right tabular-nums">{hours(e.minutes)}</span>
                <span className="text-right tabular-nums text-muted">{e.rate !== null ? `${money(e.rate)}/h` : "—"}</span>
                <span className="text-right tabular-nums">{e.billable ? money(e.amount) : "—"}</span>
                <span>
                  {!e.billable ? (
                    <span className="text-[12px] text-muted">Not billable</span>
                  ) : e.invoiceId ? (
                    <span className="px-2 py-0.5 rounded-full text-[11.5px] font-medium bg-[#E7F6EE] text-[#155C3A]">{e.invoiceNumber ?? "Billed"}</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[11.5px] font-medium bg-[#FFF4E5] text-[#8A4B14]">Unbilled</span>
                  )}
                </span>
              </div>
            ))}
            {list.length > 8 && (
              <button onClick={() => setAll((a) => !a)} className="mx-3 my-1.5 text-[12.5px] text-muted hover:text-ink underline underline-offset-2">
                {all ? "Show less" : `Show all ${list.length} entries`}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
