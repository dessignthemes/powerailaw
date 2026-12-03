"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Send, Check, X, BellRing } from "lucide-react";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import { money, shortDate, todayIso, addDays, readJson } from "@/components/invoices/shared";
import { framedPanel, smallBtnB } from "@/lib/ui";

// Accounting menu → Payment requests: ask a client to pay into trust (deposit,
// retainer, closing funds) or operating, by email with the firm's LawPay link.

type Req = {
  id: string;
  matterId: string;
  clientId: string | null;
  account: "trust" | "operating";
  amount: number;
  reason: string;
  dueDate: string | null;
  toEmail: string;
  status: "sent" | "paid" | "cancelled";
  sentAt: string | null;
  remindedAt: string | null;
  paidAt: string | null;
  createdAt: string;
};

const TEMPLATES = {
  trust: {
    subject: "Payment request: {matter}",
    message:
      "Dear {client},\n\nPlease send {amount} to be held in our attorney trust account for {matter}{reasonPart}. Payment is due {due}.{payLine}\n\nFor your security, we never send wire instructions by email. If you plan to wire funds, please call our office first to confirm the instructions by phone.\n\nThank you,",
  },
  operating: {
    subject: "Payment request: {matter}",
    message: "Dear {client},\n\nThis is a request for payment of {amount} for {matter}{reasonPart}, due {due}.{payLine}\n\nThank you,",
  },
};

export default function PaymentRequestsPage() {
  const { matters, clients } = useWorkspaceData();
  const [data, setData] = useState<{ requests: Req[]; links: { trust: boolean; operating: boolean } } | null>(null);
  const [error, setError] = useState<{ message: string; setup: boolean } | null>(null);
  const [filter, setFilter] = useState<"open" | "paid" | "all">("open");
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<Req | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [startMatter, setStartMatter] = useState<string | null>(null);

  // Opened from a matter (?matter=…): start a request for it.
  useEffect(() => {
    const t = setTimeout(() => {
      const m = new URLSearchParams(window.location.search).get("matter");
      if (m && /^[0-9a-f-]{36}$/i.test(m)) {
        setStartMatter(m);
        setCreating(true);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let live = true;
    fetch("/api/payment-requests")
      .then(readJson)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: Error & { code?: string }) => live && setError({ message: e.message, setup: e.code === "setup_required" }));
    return () => {
      live = false;
    };
  }, [reload]);

  const list = useMemo(() => (data?.requests ?? []).filter((r) => (filter === "open" ? r.status === "sent" : filter === "paid" ? r.status === "paid" : true)), [data, filter]);
  const matterOf = (id: string) => matters.find((m) => m.id === id);
  const clientOf = (id: string | null) => clients.find((c) => c.id === id);

  async function act(r: Req, body: Record<string, unknown>, done: string) {
    setBusy(r.id);
    setError(null);
    try {
      await fetch(`/api/payment-requests/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(readJson);
      setNotice(done);
      setReload((k) => k + 1);
      return true;
    } catch (e) {
      setError({ message: (e as Error).message, setup: false });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const pill = (on: boolean) => `px-3.5 py-1.5 rounded-full text-[13px] font-medium ${on ? "bg-white text-ink" : "text-muted hover:text-ink"}`;
  return (
    <div className="px-10 py-10">
      <div className="flex items-start gap-4 flex-wrap mb-6">
        <div className="flex-1 min-w-[300px]">
          <h1 className="text-[28px] font-semibold mb-1">Payment requests</h1>
          <p className="text-[14px] text-muted max-w-[760px]">Ask a client to pay into the trust account (a deposit, retainer or closing funds) or the operating account. The email includes your LawPay link with the amount filled in.</p>
        </div>
        <button onClick={() => setCreating(true)} className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-1.5">
          <Plus size={14} /> New payment request
        </button>
      </div>
      {data && (!data.links.trust || !data.links.operating) && (
        <div className="mb-4 rounded-xl bg-[#FFF1DE] text-[#8A4B14] px-4 py-3 text-[13px]">
          {!data.links.trust && !data.links.operating ? "No LawPay payment pages are set up yet" : !data.links.trust ? "No LawPay trust payment page is set up yet" : "No LawPay operating payment page is set up yet"}, so those requests will ask the client to contact the office. Add the links in Administration → Online payments.
        </div>
      )}
      {notice && <div className="mb-4 rounded-xl bg-[#E6F6EC] text-[#14532D] px-4 py-3 text-[13.5px]">{notice}</div>}
      {error && <div className={`mb-4 rounded-xl px-4 py-3 text-[13.5px] ${error.setup ? "bg-card-alt" : "bg-[#FDECEC] text-[#9F1D1D]"}`}>{error.message}</div>}
      <div className="inline-flex bg-chip rounded-full p-1 mb-4">
        {(["open", "paid", "all"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={pill(filter === f)}>
            {f === "open" ? "Waiting for payment" : f === "paid" ? "Paid" : "All"}
          </button>
        ))}
      </div>
      {!data && !error ? (
        <div className="text-[13.5px] text-muted flex items-center gap-2 py-4">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : data ? (
        <div className={`${framedPanel} overflow-x-auto`}>
          {!list.length ? (
            <div className="py-10 text-center text-[13.5px] text-muted">{filter === "open" ? "No requests waiting for payment." : "Nothing here."}</div>
          ) : (
            <table className="w-full text-[13px] min-w-[860px]">
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted bg-[#F3F2F0]">
                  <th className="font-medium px-3 py-2">Sent</th>
                  <th className="font-medium px-2 py-2">Matter · client</th>
                  <th className="font-medium px-2 py-2">Into</th>
                  <th className="font-medium px-2 py-2">For</th>
                  <th className="font-medium px-2 py-2 text-right">Amount</th>
                  <th className="font-medium px-2 py-2">Status</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const m = matterOf(r.matterId);
                  const overdue = r.status === "sent" && !!r.dueDate && r.dueDate < todayIso();
                  return (
                    <tr key={r.id} className="border-t border-[#EBEAE7] align-top">
                      <td className="px-3 py-2 whitespace-nowrap">{shortDate((r.sentAt ?? r.createdAt).slice(0, 10))}</td>
                      <td className="px-2 py-2">
                        <Link href={`/dashboard/matters/${r.matterId}?tab=accounting&sub=${r.account === "trust" ? "trust" : "operating"}`} className="font-medium hover:underline underline-offset-2">
                          {m?.matterNumber ?? m?.title ?? "Matter"}
                        </Link>
                        <span className="block text-[12px] text-muted">
                          {clientOf(r.clientId)?.name ?? ""} · {r.toEmail}
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <span className={`text-[11.5px] font-medium rounded-full px-2 py-0.5 ${r.account === "trust" ? "bg-[#EDE7FB] text-[#4C2E91]" : "bg-card-alt"}`}>{r.account === "trust" ? "Trust" : "Operating"}</span>
                      </td>
                      <td className="px-2 py-2">
                        {r.reason || "—"}
                        {r.dueDate && <span className={`block text-[12px] ${overdue ? "text-[#B42318]" : "text-muted"}`}>Due {shortDate(r.dueDate)}</span>}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums font-medium">{money(r.amount)}</td>
                      <td className="px-2 py-2">
                        {r.status === "paid" ? (
                          <span className="text-green-700">Paid {r.paidAt ? shortDate(r.paidAt.slice(0, 10)) : ""}</span>
                        ) : r.status === "cancelled" ? (
                          <span className="text-muted">Cancelled</span>
                        ) : (
                          <span className={overdue ? "text-[#B42318]" : ""}>
                            Waiting{r.remindedAt ? ` · reminded ${shortDate(r.remindedAt.slice(0, 10))}` : ""}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {r.status === "sent" && (
                          <div className="flex gap-1.5 justify-end flex-wrap">
                            <button onClick={() => setPaying(r)} disabled={!!busy} className={smallBtnB}>
                              <Check size={12} /> Mark paid
                            </button>
                            <button
                              onClick={() => act(r, { action: "remind", ...TEMPLATES[r.account] }, "Reminder sent.")}
                              disabled={!!busy}
                              className={smallBtnB}
                              title="Email the request again"
                            >
                              {busy === r.id ? <Loader2 size={12} className="animate-spin" /> : <BellRing size={12} />} Remind
                            </button>
                            <button onClick={() => act(r, { action: "cancel" }, "Request cancelled.")} disabled={!!busy} className={smallBtnB} title="No longer needed">
                              <X size={12} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      {creating && (
        <NewRequest
          initialMatter={startMatter}
          onClose={() => {
            setCreating(false);
            setStartMatter(null);
          }}
          onSent={(to) => {
            setCreating(false);
            setStartMatter(null);
            setNotice(`Payment request sent to ${to}.`);
            setReload((k) => k + 1);
          }}
        />
      )}
      {paying && (
        <MarkPaid
          req={paying}
          onClose={() => setPaying(null)}
          onSave={async (body) => {
            if (await act(paying, { action: "paid", ...body }, paying.account === "trust" ? "Marked paid. The deposit is on the matter's trust ledger." : "Marked paid. The payment is on the matter's operating account.")) setPaying(null);
          }}
          busy={busy === paying.id}
        />
      )}
    </div>
  );
}

const input = "w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] outline-none focus:border-btn-ring";
const lbl = "block text-[12.5px] text-muted mb-1 mt-3";

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-[540px] p-6 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function NewRequest({ initialMatter, onClose, onSent }: { initialMatter: string | null; onClose: () => void; onSent: (to: string) => void }) {
  const { matters, clients } = useWorkspaceData();
  const [matterId, setMatterId] = useState(initialMatter ?? "");
  const [account, setAccount] = useState<"trust" | "operating">("trust");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [dueDate, setDueDate] = useState(addDays(todayIso(), 7));
  const [to, setTo] = useState<string | null>(null);
  const [subject, setSubject] = useState(TEMPLATES.trust.subject);
  const [message, setMessage] = useState(TEMPLATES.trust.message);
  const [signature, setSignature] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matter = matters.find((m) => m.id === matterId);
  const clientEmail = clients.find((c) => c.id === matter?.clientId)?.email ?? "";
  const email = to ?? clientEmail;

  function pickAccount(a: "trust" | "operating") {
    setAccount(a);
    setSubject(TEMPLATES[a].subject);
    setMessage(TEMPLATES[a].message);
  }
  async function send() {
    setBusy(true);
    setError(null);
    try {
      await fetch("/api/payment-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matterId, account, amount: Number(amount), reason, dueDate, to: email, subject, message, signature }),
      }).then(readJson);
      onSent(email);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const sorted = useMemo(() => [...matters].filter((m) => !["Closed", "Not proceeding"].includes(m.status) || m.id === matterId), [matters, matterId]);
  return (
    <Shell title="New payment request" onClose={onClose}>
      <label className={lbl}>Matter</label>
      <select
        value={matterId}
        onChange={(e) => {
          setMatterId(e.target.value);
          setTo(null);
        }}
        className={input}
      >
        <option value="">Pick the matter…</option>
        {sorted.map((m) => (
          <option key={m.id} value={m.id}>
            {m.matterNumber ? `${m.matterNumber} · ` : ""}
            {m.title}
          </option>
        ))}
      </select>
      <label className={lbl}>Pay into</label>
      <div className="inline-flex bg-chip rounded-full p-1">
        {(["trust", "operating"] as const).map((a) => (
          <button key={a} onClick={() => pickAccount(a)} className={`px-4 py-1.5 rounded-full text-[13px] font-medium ${account === a ? "bg-white text-ink" : "text-muted"}`}>
            {a === "trust" ? "Trust account" : "Operating account"}
          </button>
        ))}
      </div>
      <p className="text-[12px] text-muted mt-1">{account === "trust" ? "Client money held for them: deposits, retainers, closing funds." : "Money that belongs to the firm: earned fees, costs."}</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={lbl}>Amount</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-[13.5px]">$</span>
            <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} pl-6`} placeholder="0.00" />
          </div>
        </div>
        <div>
          <label className={lbl}>Due</label>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={input} />
        </div>
      </div>
      <label className={lbl}>For (optional)</label>
      <input value={reason} onChange={(e) => setReason(e.target.value)} className={input} placeholder={account === "trust" ? "e.g. Deposit on contract, retainer" : "e.g. Legal fee"} />
      <label className={lbl}>Send to</label>
      <input value={email} onChange={(e) => setTo(e.target.value)} className={input} placeholder="client@example.com" />
      <label className={lbl}>Subject</label>
      <input value={subject} onChange={(e) => setSubject(e.target.value)} className={input} />
      <label className={lbl}>Message</label>
      <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={8} className={`${input} resize-y`} />
      <p className="text-[11.5px] text-muted mt-1">Filled in: {"{client} {amount} {matter} {reasonPart} {due} {firm} {payLine}"} (the LawPay link with the amount)</p>
      <label className="flex items-center gap-2 text-[13px] mt-3">
        <input type="checkbox" checked={signature} onChange={(e) => setSignature(e.target.checked)} /> Add my email signature
      </label>
      {error && <div className="mt-3 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-3 py-2 text-[13px]">{error}</div>}
      <div className="flex justify-end gap-2 mt-5">
        <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
          Cancel
        </button>
        <button onClick={send} disabled={busy || !matterId || !(Number(amount) > 0) || !email.trim()} className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send request
        </button>
      </div>
    </Shell>
  );
}

const RECEIVED: [string, string, string][] = [
  ["online", "LawPay", "LawPay (online)"],
  ["check", "Check", "Check"],
  ["wire", "Wire", "Wire"],
  ["ach", "ACH / Electronic transfer", "ACH / electronic transfer"],
  ["cashiers_check", "Cashier's Check", "Cashier's check"],
  ["cash", "Cash", "Cash"],
];

function MarkPaid({ req, onClose, onSave, busy }: { req: Req; onClose: () => void; onSave: (b: Record<string, unknown>) => void; busy: boolean }) {
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState(String(req.amount));
  const [method, setMethod] = useState("online");
  const m = RECEIVED.find((x) => x[0] === method)!;
  return (
    <Shell title="Mark as paid" onClose={onClose}>
      <p className="text-[13px] text-muted mb-1">
        This records the {req.account === "trust" ? "deposit on the matter's trust ledger" : "payment on the matter's operating account"}. Record it once the money has actually arrived.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={lbl}>Date received</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
        </div>
        <div>
          <label className={lbl}>Amount received</label>
          <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={input} />
        </div>
      </div>
      <label className={lbl}>Received by</label>
      <select value={method} onChange={(e) => setMethod(e.target.value)} className={input}>
        {RECEIVED.map(([k, , l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <div className="flex justify-end gap-2 mt-5">
        <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-chip">
          Cancel
        </button>
        <button onClick={() => onSave({ date, amount: Number(amount), method, methodName: m[1] })} disabled={busy || !(Number(amount) > 0)} className="bg-dark text-white px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2 disabled:opacity-50">
          {busy && <Loader2 size={14} className="animate-spin" />} Record payment
        </button>
      </div>
    </Shell>
  );
}
