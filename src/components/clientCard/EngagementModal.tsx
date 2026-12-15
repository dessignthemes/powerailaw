"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { UploadError } from "@/lib/pdf/upload";
import { personName, type CardType, type Profile } from "@/lib/clients/card";
import { Field, input, smallSelect } from "@/components/clientCard/cardUi";
import type { MatterLite } from "@/components/clientCard/CardDocuments";

export default function EngagementModal({ cardType, profile, dear, matters, onClose, onCreate }: {
  cardType: CardType; profile: Profile; dear: string; matters: MatterLite[];
  onClose: () => void; onCreate: (opts: Record<string, string>, matterId: string | null) => Promise<void>;
}) {
  const a = profile.address.street;
  const property = [a.street, a.aptNo ? `${a.aptType || "Apt."} ${a.aptNo}` : "", a.city, [a.state, a.zip].filter(Boolean).join(" ")].map((x) => x.trim()).filter(Boolean).join(", ");
  const names = cardType === "company" ? profile.company.name : personName(profile.people[0]); // "Your Ref" is the lead client
  const [matterId, setMatterId] = useState(matters[0]?.id ?? "");
  const [kind, setKind] = useState("purchase - residential");
  const [prop, setProp] = useState(property);
  const [ourRef, setOurRef] = useState(`PR:REP-${new Date().getFullYear()}-`);
  const [yourRef, setYourRef] = useState(names);
  const [dearLine, setDearLine] = useState(dear);
  const [date, setDate] = useState(new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 py-6" onClick={() => !busy && onClose()}>
      <div className="bg-cream rounded-2xl w-full max-w-[600px] max-h-full overflow-y-auto p-7 " onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-1">
          <h2 className="text-[20px] font-semibold">Engagement agreement</h2>
          <button onClick={onClose} disabled={busy} className="text-muted hover:text-ink" aria-label="Close"><X size={18} /></button>
        </div>
        <p className="text-[13.5px] text-muted mb-5">Real estate purchase letter, filled in from this client card. You get a Word file to review, and it&apos;s saved to the matter&apos;s Documents.</p>
        <div className="grid gap-3">
          <Field label="Matter">
            <select value={matterId} onChange={(e) => setMatterId(e.target.value)} className={`${smallSelect} w-full`}>
              {matters.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              <option value="">Don&apos;t save to a matter (download only)</option>
            </select>
          </Field>
          <Field label="Transaction">
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={`${smallSelect} w-full`}>
              {["purchase - residential", "purchase - commercial", "purchase - new construction", "purchase - multi-family"].map((k) => <option key={k}>{k}</option>)}
            </select>
          </Field>
          <Field label="Property"><input value={prop} onChange={(e) => setProp(e.target.value)} placeholder="317 Alpine Street, Lacey, NJ 08731" className={input} /></Field>
          <Field label="Our ref"><input value={ourRef} onChange={(e) => setOurRef(e.target.value)} className={input} /></Field>
          <Field label="Your ref"><input value={yourRef} onChange={(e) => setYourRef(e.target.value)} className={input} /></Field>
          <Field label="Dear"><input value={dearLine} onChange={(e) => setDearLine(e.target.value)} className={input} /></Field>
          <Field label="Date"><input value={date} onChange={(e) => setDate(e.target.value)} className={input} /></Field>
        </div>
        <p className="text-[12.5px] text-muted mt-3">The letter reads: &quot;Representing {cardType === "company" ? profile.company.name : profile.people.map(personName).filter(Boolean).join(" and ") || "…"} with the {kind} of {prop || "…"}.&quot;</p>
        {err && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-700">{err}</div>}
        <div className="flex justify-end gap-2 mt-6">
          <button onClick={onClose} disabled={busy} className="bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">Cancel</button>
          <button
            disabled={busy || !prop.trim()}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await onCreate({ description: `${kind} of ${prop.trim()}`, ourRef, yourRef, dear: dearLine, date }, matterId || null);
              } catch (e) {
                setErr(e instanceof UploadError ? e.message : (e as Error).message);
                setBusy(false);
              }
            }}
            className="bg-btn hover:bg-btn-hover px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Create agreement
          </button>
        </div>
      </div>
    </div>
  );
}
