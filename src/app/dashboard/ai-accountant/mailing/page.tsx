"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Send, FileText, Check, AlertCircle } from "lucide-react";
import { money, shortDate, readJson, statusOf, type Invoice } from "@/components/invoices/shared";
import { framedPanel } from "@/lib/ui";

// Accounting menu → Invoice mailing / Statement mailing / Share (trust) statement.
// Each email goes from your own mailbox with the PDF attached, and is filed on
// the matter's Communication tab.

type InvRow = Invoice & { matterNumber: string | null; matterTitle: string | null; clientName: string | null; clientEmail: string | null; sentAt: string | null };
type StRow = { matterId: string; matterNumber: string | null; matterTitle: string; clientName: string | null; clientEmail: string | null; owed: number; trust: number };
type Tab = "invoices" | "statements";
type SType = "account" | "trust";
type Result = { ok: boolean; text: string };

const TEMPLATES: Record<"invoice" | SType, { subject: string; message: string }> = {
  invoice: {
    subject: "Invoice {number} from {firm}",
    message: "Dear {client},\n\nPlease find attached invoice {number} for {matter}. The balance due is {amount}, due {due}.{payLine}\n\nThank you,",
  },
  account: {
    subject: "Statement of account: {matter}",
    message: "Dear {client},\n\nPlease find attached your statement of account for {matter}. The balance due is {amount}.\n\nThank you,",
  },
  trust: {
    subject: "Trust account statement: {matter}",
    message: "Dear {client},\n\nAttached is a statement of the funds we hold for you in our attorney trust account for {matter}. The balance currently held in trust is {amount}.\n\nPlease let us know if you have any questions.",
  },
};

export default function MailingPage() {
  const [tab, setTab] = useState<Tab>("invoices");
  const [stype, setStype] = useState<SType>("account");
  const [invFilter, setInvFilter] = useState<"unpaid" | "unsent" | "all">("unpaid");
  const [inv, setInv] = useState<InvRow[] | null>(null);
  const [st, setSt] = useState<StRow[] | null>(null);
  const [error, setError] = useState<{ message: string; setup: boolean } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [subject, setSubject] = useState(TEMPLATES.invoice.subject);
  const [message, setMessage] = useState(TEMPLATES.invoice.message);
  const [signature, setSignature] = useState(true);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [reload, setReload] = useState(0);

  // Opened as "Share statement" / "Statement mailing" from the menu.
  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      if (q.get("tab") === "statements") {
        const ty = q.get("type") === "trust" ? "trust" : "account";
        setTab("statements");
        setStype(ty);
        setSubject(TEMPLATES[ty].subject);
        setMessage(TEMPLATES[ty].message);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let live = true;
    fetch(`/api/mailing?kind=${tab}`)
      .then(readJson)
      .then((d: { rows: InvRow[] | StRow[] }) => {
        if (!live) return;
        if (tab === "invoices") setInv(d.rows as InvRow[]);
        else setSt(d.rows as StRow[]);
        setError(null);
      })
      .catch((e: Error & { code?: string }) => live && setError({ message: e.message, setup: e.code === "setup_required" }));
    return () => {
      live = false;
    };
  }, [tab, reload]);

  function switchTo(t: Tab, ty: SType = stype) {
    setTab(t);
    setStype(ty);
    setPicked(new Set());
    setResults({});
    const tpl = TEMPLATES[t === "invoices" ? "invoice" : ty];
    setSubject(tpl.subject);
    setMessage(tpl.message);
  }

  const invList = useMemo(
    () => (inv ?? []).filter((i) => (invFilter === "unpaid" ? i.status === "unpaid" || i.status === "partial" : invFilter === "unsent" ? !i.sentAt : true)),
    [inv, invFilter]
  );
  const stList = useMemo(() => (st ?? []).filter((r) => (stype === "trust" ? Math.abs(r.trust) > 0.004 : r.owed > 0.004)), [st, stype]);
  const keys = tab === "invoices" ? invList.map((i) => i.id) : stList.map((r) => r.matterId);
  const allOn = keys.length > 0 && keys.every((k) => picked.has(k));
  const toggle = (k: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  async function send() {
    setSending(true);
    const todo = keys.filter((k) => picked.has(k));
    for (const k of todo) {
      const body =
        tab === "invoices"
          ? { kind: "invoice", id: k, subject, message, signature, to: emails[k] || undefined }
          : { kind: "statement", matterId: k, type: stype, subject, message, signature, to: emails[k] || undefined };
      try {
        const d = (await fetch("/api/mailing/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(readJson)) as { to: string[] };
        setResults((r) => ({ ...r, [k]: { ok: true, text: `Sent to ${d.to.join(", ")}` } }));
        setPicked((s) => {
          const n = new Set(s);
          n.delete(k);
          return n;
        });
      } catch (e) {
        setResults((r) => ({ ...r, [k]: { ok: false, text: (e as Error).message } }));
      }
    }
    setSending(false);
    if (tab === "invoices") setReload((x) => x + 1);
  }

  const pill = (on: boolean) => `px-3.5 py-1.5 rounded-full text-[13px] font-medium ${on ? "bg-white text-ink" : "text-muted hover:text-ink"}`;
  const pdfHref = (k: string) => (tab === "invoices" ? `/api/mailing/pdf?invoice=${k}` : `/api/mailing/pdf?matter=${k}&type=${stype}`);
  const count = keys.filter((k) => picked.has(k)).length;
  const emailCell = (k: string, email: string | null) => (
    <input
      value={emails[k] ?? email ?? ""}
      onChange={(e) => setEmails((m) => ({ ...m, [k]: e.target.value }))}
      placeholder="No email: type one"
      className={`w-full min-w-[180px] bg-white border rounded-lg px-2 py-1 text-[12.5px] ${!email && !emails[k] ? "border-[#E8B4B4]" : "border-line"}`}
    />
  );
  const resultCell = (k: string) => {
    const r = results[k];
    if (!r) return null;
    return (
      <span className={`flex items-start gap-1 text-[12px] ${r.ok ? "text-green-700" : "text-[#9F1D1D]"}`}>
        {r.ok ? <Check size={13} className="mt-0.5 flex-shrink-0" /> : <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />} {r.text}
      </span>
    );
  };

  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">Invoice &amp; statement mailing</h1>
      <p className="text-[14px] text-muted mb-6 max-w-[780px]">Email invoices and statements to clients, several at once. Each one goes from your own mailbox with the PDF attached, and is filed on the matter&apos;s Communication tab.</p>

      <div className="flex items-center gap-3 flex-wrap mb-4">
        <div className="inline-flex bg-chip rounded-full p-1">
          <button onClick={() => switchTo("invoices")} className={pill(tab === "invoices")}>
            Invoices
          </button>
          <button onClick={() => switchTo("statements", "account")} className={pill(tab === "statements" && stype === "account")}>
            Statements of account
          </button>
          <button onClick={() => switchTo("statements", "trust")} className={pill(tab === "statements" && stype === "trust")}>
            Trust statements
          </button>
        </div>
        {tab === "invoices" && (
          <div className="inline-flex bg-chip rounded-full p-1">
            {(["unpaid", "unsent", "all"] as const).map((f) => (
              <button key={f} onClick={() => setInvFilter(f)} className={pill(invFilter === f)}>
                {f === "unpaid" ? "Unpaid" : f === "unsent" ? "Not sent yet" : "All"}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <div className={`mb-4 rounded-xl px-4 py-3 text-[13.5px] ${error.setup ? "bg-card-alt" : "bg-[#FDECEC] text-[#9F1D1D]"}`}>{error.message}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-5 items-start">
        <div className={`${framedPanel} overflow-x-auto`}>
          {(tab === "invoices" ? !inv : !st) && !error ? (
            <div className="py-10 text-[13.5px] text-muted flex items-center justify-center gap-2">
              <Loader2 size={14} className="animate-spin" /> Loading…
            </div>
          ) : !keys.length ? (
            <div className="py-10 text-center text-[13.5px] text-muted">
              {tab === "invoices" ? "No invoices here." : stype === "trust" ? "No matters with money in trust." : "No matters with a balance owed."}
            </div>
          ) : (
            <table className="w-full text-[13px] min-w-[760px]">
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-muted bg-[#F3F2F0]">
                  <th className="px-3 py-2 w-8">
                    <input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(keys))} aria-label="Select all" />
                  </th>
                  <th className="font-medium px-2 py-2">{tab === "invoices" ? "Invoice" : "Matter"}</th>
                  <th className="font-medium px-2 py-2">Client · email</th>
                  <th className="font-medium px-2 py-2 text-right">{tab === "invoices" ? "Owed" : stype === "trust" ? "In trust" : "Owed"}</th>
                  <th className="font-medium px-3 py-2">{tab === "invoices" ? "Status" : ""}</th>
                </tr>
              </thead>
              <tbody>
                {tab === "invoices"
                  ? invList.map((i) => {
                      const s = statusOf(i);
                      return (
                        <tr key={i.id} className="border-t border-[#EBEAE7] align-top">
                          <td className="px-3 py-2">
                            <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Select ${i.number}`} />
                          </td>
                          <td className="px-2 py-2">
                            <span className="font-medium">{i.number}</span>
                            <span className="block text-[12px] text-muted">
                              {shortDate(i.issueDate)}
                              {i.matterId ? (
                                <>
                                  {" · "}
                                  <Link href={`/dashboard/matters/${i.matterId}?tab=accounting&sub=operating`} className="hover:underline underline-offset-2">
                                    {i.matterNumber ?? i.matterTitle}
                                  </Link>
                                </>
                              ) : null}
                            </span>
                            <a href={pdfHref(i.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink mt-0.5">
                              <FileText size={12} /> View PDF
                            </a>
                          </td>
                          <td className="px-2 py-2">
                            <span className="block mb-1">{i.clientName ?? "—"}</span>
                            {emailCell(i.id, i.clientEmail)}
                            {resultCell(i.id)}
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums font-medium">{money(i.total - i.amountPaid)}</td>
                          <td className="px-3 py-2">
                            <span className={`text-[11.5px] font-medium rounded-full px-2 py-0.5 ${s.cls}`}>{s.label}</span>
                            <span className="block text-[12px] text-muted mt-1">{i.sentAt ? `Emailed ${shortDate(i.sentAt.slice(0, 10))}` : "Not emailed yet"}</span>
                          </td>
                        </tr>
                      );
                    })
                  : stList.map((r) => (
                      <tr key={r.matterId} className="border-t border-[#EBEAE7] align-top">
                        <td className="px-3 py-2">
                          <input type="checkbox" checked={picked.has(r.matterId)} onChange={() => toggle(r.matterId)} aria-label={`Select ${r.matterNumber ?? r.matterTitle}`} />
                        </td>
                        <td className="px-2 py-2">
                          <Link href={`/dashboard/matters/${r.matterId}?tab=accounting&sub=${stype === "trust" ? "trust" : "summary"}`} className="font-medium hover:underline underline-offset-2">
                            {r.matterNumber ?? r.matterTitle}
                          </Link>
                          {r.matterNumber && <span className="block text-[12px] text-muted truncate max-w-[260px]">{r.matterTitle}</span>}
                          <a href={pdfHref(r.matterId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink mt-0.5">
                            <FileText size={12} /> View PDF
                          </a>
                        </td>
                        <td className="px-2 py-2">
                          <span className="block mb-1">{r.clientName ?? "—"}</span>
                          {emailCell(r.matterId, r.clientEmail)}
                          {resultCell(r.matterId)}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-medium">{money(stype === "trust" ? r.trust : r.owed)}</td>
                        <td className="px-3 py-2" />
                      </tr>
                    ))}
              </tbody>
            </table>
          )}
        </div>

        <div className={`${framedPanel} p-4`}>
          <div className="text-[14px] font-semibold mb-3">Email</div>
          <label className="block text-[12.5px] text-muted mb-1">Subject</label>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] mb-3" />
          <label className="block text-[12.5px] text-muted mb-1">Message</label>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={9} className="w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] resize-y" />
          <p className="text-[11.5px] text-muted mt-1 leading-relaxed">
            Filled in for each client: {"{client}"} {"{matter}"} {"{amount}"}
            {tab === "invoices" ? " {number} {due} {total} {payLine} (the LawPay link, if set up)" : ""} {"{firm}"}
          </p>
          <label className="flex items-center gap-2 text-[13px] mt-3">
            <input type="checkbox" checked={signature} onChange={(e) => setSignature(e.target.checked)} /> Add my email signature
          </label>
          <button
            onClick={send}
            disabled={sending || !count || !subject.trim()}
            className="mt-4 w-full bg-dark text-white px-4 py-2.5 rounded-full text-[13.5px] font-medium flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {sending ? "Sending…" : count ? `Email ${count} ${tab === "invoices" ? `invoice${count === 1 ? "" : "s"}` : `statement${count === 1 ? "" : "s"}`}` : "Tick who to email"}
          </button>
          <p className="text-[11.5px] text-muted mt-2">Sent one by one from your Outlook (or Gmail), so they appear in your Sent folder.</p>
        </div>
      </div>
    </div>
  );
}
