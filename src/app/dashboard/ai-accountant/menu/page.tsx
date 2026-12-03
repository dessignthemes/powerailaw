"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import LedgerEntryModal, { type EntryType } from "@/components/accounting/LedgerEntryModal";
import { framedPanel } from "@/lib/ui";

// AI Accountant → Accounting menu: every accounting action in one place.
// ("soon" items show "Coming next" and open nothing.)

type Item = { label: string; hint: string; href?: string; entry?: EntryType; soon?: boolean };
type Section = { title: string; items: Item[] };

const SECTIONS: Section[] = [
  {
    title: "Operating accounting",
    items: [
      { label: "Create invoices", hint: "Bill a matter: flat fee or unbilled time", href: "/dashboard/ai-accountant?tab=invoices" },
      { label: "Change invoice status", hint: "Approve, send back, record payments, void", href: "/dashboard/ai-accountant?tab=invoices" },
      { label: "Overdue invoices", hint: "Invoices past their due date", href: "/dashboard/ai-accountant?tab=invoices" },
      { label: "Invoice mailing", hint: "Email invoices to clients, several at once", href: "/dashboard/ai-accountant/mailing" },
      { label: "Apply retainer to invoices", hint: "Pay an invoice from the client's trust money", entry: "trust_to_operating" },
      { label: "Statement mailing", hint: "Email account statements to clients", href: "/dashboard/ai-accountant/mailing?tab=statements&type=account" },
      { label: "Timesheet", hint: "Everyone's time, by day and week", href: "/dashboard/time-tracking" },
      { label: "Time & fees", hint: "Time logged on a matter: open the matter → Accounting", href: "/dashboard/matters" },
      { label: "Expense recoveries", hint: "A cost paid for a client, to bill back", entry: "operating_expense" },
      { label: "New bank deposit", hint: "A payment received into operating", entry: "operating_payment" },
    ],
  },
  {
    title: "Trust accounting",
    items: [
      { label: "New bank deposit", hint: "Money received into trust for a client", entry: "trust_deposit" },
      { label: "Pay out of trust", hint: "Trust check, wire or electronic transfer", entry: "trust_disbursement" },
      { label: "Bank account register", hint: "The trust checkbook, every matter, running balance", href: "/dashboard/ai-accountant/trust-register" },
      { label: "Reconcile account", hint: "Monthly three-way reconciliation", href: "/dashboard/ai-accountant/reconcile" },
      { label: "Trust to receivables transfer", hint: "Earned fees from trust to operating", entry: "trust_to_operating" },
      { label: "Payment requests", hint: "Ask a client to pay into trust or operating", href: "/dashboard/ai-accountant/requests" },
      { label: "Share statement", hint: "Send a client their trust ledger", href: "/dashboard/ai-accountant/mailing?tab=statements&type=trust" },
    ],
  },
  {
    title: "General",
    items: [
      { label: "Print checks", hint: "Trust and operating checks on check stock", href: "/dashboard/ai-accountant/checks" },
      { label: "Search transactions", hint: "Find any payment, deposit or check", href: "/dashboard/ai-accountant/search" },
      { label: "Firm performance", hint: "Books → Reports: profit and loss, by matter", href: "/dashboard/ai-accountant" },
      { label: "QuickBooks export", hint: "Journal entries for QuickBooks Online", href: "/dashboard/ai-accountant/quickbooks" },
      { label: "Settings", hint: "Bank accounts, payment types, codes, invoice terms", href: "/dashboard/ai-accountant/settings" },
    ],
  },
];

export default function AccountingMenuPage() {
  const { matters } = useWorkspaceData();
  const [entry, setEntry] = useState<EntryType | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const row = "w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-left transition-colors";
  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">Accounting menu</h1>
      <p className="text-[14px] text-muted mb-6">Everything for the operating and trust accounts in one place.</p>
      {notice && <div className="mb-5 rounded-xl bg-[#E6F6EC] text-[#14532D] px-4 py-3 text-[13.5px]">{notice}</div>}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
        {SECTIONS.map((s) => (
          <div key={s.title} className={framedPanel}>
            <div className="px-4 pt-3.5 pb-2 text-[15px] font-semibold">{s.title}</div>
            <div className="p-1.5 pt-0">
              {s.items.map((it) => {
                const body = (
                  <>
                    <span className="flex-1 min-w-0">
                      <span className={`block text-[13.5px] font-medium ${it.soon ? "text-muted" : ""}`}>{it.label}</span>
                      <span className="block text-[12px] text-muted">{it.hint}</span>
                    </span>
                    {it.soon ? (
                      <span className="text-[11px] font-medium bg-card-alt text-muted rounded-full px-2 py-0.5 whitespace-nowrap">Coming next</span>
                    ) : (
                      <ChevronRight size={14} className="text-muted flex-shrink-0" />
                    )}
                  </>
                );
                const key = `${s.title}-${it.label}`;
                if (it.soon)
                  return (
                    <div key={key} className={`${row} cursor-default`}>
                      {body}
                    </div>
                  );
                if (it.href)
                  return (
                    <Link key={key} href={it.href} className={`${row} hover:bg-[#F3F2F0]`}>
                      {body}
                    </Link>
                  );
                return (
                  <button key={key} onClick={() => setEntry(it.entry!)} className={`${row} hover:bg-[#F3F2F0]`}>
                    {body}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {entry && (
        <LedgerEntryModal
          type={entry}
          matters={matters}
          onClose={() => setEntry(null)}
          onSaved={() => {
            setEntry(null);
            setNotice("Saved. It's on the matter's Accounting tab and in the books.");
          }}
        />
      )}
    </div>
  );
}
