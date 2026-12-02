"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Building2, Loader2, X } from "lucide-react";
import SelectBox from "@/components/SelectBox";
import ContactRelationships from "@/components/records/ContactRelationships";
import MatterLinks from "@/components/matters/MatterLinks";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import { chipTone, groupTone } from "@/lib/ui";
import { COMPANY_ROLES, PERSON_ROLES, VENDOR_TYPES, GOVERNMENT_TYPES, type Contact, type ContactCategory } from "@/lib/records/contactTypes";

type Meta = { kind: string; category: ContactCategory; vendorType: string; role: string; employerId: string | null };

const GROUPS: [Exclude<ContactCategory, "">, string][] = [
  ["client", "Client"],
  ["vendor", "Vendor / supplier"],
  ["government", "Government"],
  ["other", "Other"],
];

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 mt-7 mb-3 first:mt-0">
      <span className="text-[12px] font-semibold uppercase tracking-wide text-muted whitespace-nowrap">{children}</span>
      <span className="h-px bg-line flex-1" />
    </div>
  );
}

// "Contact type" on a contact's full card: group (Client, Vendor…), vendor or
// office type, role, the company they work at (or, for a company, who works
// there), related people and matters. Each change is saved straight away.
export default function ContactTypePanel({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const { matters } = useWorkspaceData();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [all, setAll] = useState<Contact[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    let live = true;
    fetch(`/api/contact-cards/${id}`)
      .then((r) => r.json())
      .then((d) => live && d.contact && setMeta(d.contact as Meta))
      .catch(() => undefined);
    fetch("/api/contacts")
      .then((r) => r.json())
      .then((d) => live && setAll((d.contacts ?? []) as Contact[]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id]);

  const self = all.find((c) => c.id === id) ?? null;
  const companies = useMemo(() => all.filter((c) => c.kind !== "person" && c.id !== id), [all, id]);
  const employer = meta?.employerId ? companies.find((c) => c.id === meta.employerId) ?? null : null;
  const matches = q.trim() ? companies.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const people = meta && meta.kind !== "person" ? all.filter((c) => c.employerId === id) : [];

  async function save(patch: Partial<Meta>) {
    if (!meta) return;
    const before = meta;
    setMeta({ ...meta, ...patch });
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/contact-cards/${id}/meta`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "That couldn't be saved. Please try again.");
      setMeta(d.contact as Meta);
    } catch (e) {
      setMeta(before);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Clients have a full client card (intake, portal, conflict checks): picking Client moves them there.
  async function makeClient() {
    if (!confirm(`Make ${name} a client? They get a full client card (intake, client portal, conflict checks) and this contact card moves into it.`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/contacts/${id}/client-card`, { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { clientId?: string; error?: string };
      if (!res.ok || !d.clientId) throw new Error(d.error ?? "The client card couldn't be made. Please try again.");
      router.push(`/dashboard/client-intake?card=${d.clientId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!meta) return <div className="text-[14px] text-muted flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>;
  const person = meta.kind === "person";
  const roles = person ? PERSON_ROLES : COMPANY_ROLES;
  const types = meta.category === "government" ? GOVERNMENT_TYPES : VENDOR_TYPES;

  return (
    <div className="max-w-[760px]">
      <Heading>Group</Heading>
      <div className="flex flex-wrap items-center gap-2">
        {GROUPS.map(([k, l]) => (
          <button
            key={k}
            disabled={busy}
            onClick={() => (k === "client" ? void makeClient() : void save({ category: meta.category === k ? "" : k }))}
            className={`px-3 py-1 rounded-full text-[12.5px] font-medium border transition-colors disabled:opacity-60 ${
              meta.category === k ? (k === "other" ? "bg-btn border-btn text-ink" : chipTone[groupTone(k)]) : "bg-white border-[#E3E0DB] text-ink hover:bg-chip"
            }`}
          >
            {l}
          </button>
        ))}
        {busy && <Loader2 size={14} className="animate-spin text-muted" />}
      </div>
      <div className="text-[12px] text-muted mt-1.5">
        {meta.category === "vendor"
          ? "Vendors are companies (and their people) the firm works with: title companies, law firms, lenders…"
          : meta.category === "government"
            ? "Courts, county clerks, townships, tax offices and state or federal agencies (and the people who work there)."
            : "Pick Client for anyone the firm represents (they get a full client card and are checked for conflicts), or Vendor for title companies, law firms, lenders and the like."}
      </div>
      {(meta.category === "vendor" || meta.category === "government") && (
        <div className="mt-3 max-w-[300px]">
          <SelectBox label={meta.category === "government" ? "Office type" : "Vendor type"} value={meta.vendorType} onChange={(v) => void save({ vendorType: v })}>
            <option value="">{meta.category === "government" ? "Office type" : "Vendor type"}</option>
            {types.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
            {meta.vendorType && !types.includes(meta.vendorType) && <option value={meta.vendorType}>{meta.vendorType}</option>}
          </SelectBox>
        </div>
      )}

      <Heading>Role</Heading>
      <div className="max-w-[300px]">
        <SelectBox label="Role" value={meta.role} onChange={(v) => void save({ role: v })}>
          <option value="">Choose a role</option>
          {roles.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
          {meta.role && !roles.includes(meta.role) && <option value={meta.role}>{meta.role}</option>}
        </SelectBox>
      </div>

      {person ? (
        <>
          <Heading>Works at</Heading>
          {employer ? (
            <div className="flex items-center gap-2 max-w-[420px] border border-line rounded-lg px-3 py-2 text-[14px]">
              <Building2 size={14} className="text-muted flex-shrink-0" />
              <Link href={`/dashboard/records/${employer.id}`} className="truncate hover:underline underline-offset-2">{employer.name}</Link>
              <button onClick={() => void save({ employerId: null })} className="ml-auto text-muted hover:text-ink" aria-label="Doesn't work there">
                <X size={14} />
              </button>
            </div>
          ) : (
            <div className="relative max-w-[420px]">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies in Contacts" className="w-full border border-line rounded-lg px-3 py-2 text-[14px] bg-white outline-none focus:border-ink placeholder:text-muted/70" />
              {matches.length > 0 && (
                <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-10 bg-white border border-line rounded-xl p-1">
                  {matches.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setQ("");
                        void save({ employerId: c.id, ...(!meta.category && c.category ? { category: c.category } : {}) });
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-[13.5px] hover:bg-chip flex items-center gap-2"
                    >
                      <Building2 size={13} className="text-muted" /> {c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <Heading>People who work here ({people.length})</Heading>
          {people.length ? (
            <div className="grid gap-1 max-w-[560px]">
              {people.map((p) => (
                <Link key={p.id} href={`/dashboard/records/${p.id}`} className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-[#F3F2F0]">
                  <span className="text-[13.5px] font-medium truncate">{p.name}</span>
                  <span className="text-[12px] text-muted truncate">{[p.role, p.email, p.phone].filter(Boolean).join(" · ")}</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="text-[12.5px] text-muted">No one yet. Open a person and pick this company under “Works at”.</div>
          )}
        </>
      )}

      {error && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-700">{error}</div>}

      {self && (
        <>
          <div className="mt-7 pt-5 border-t border-line">
            <ContactRelationships contact={self} allContacts={all} onOpenContact={(c) => router.push(`/dashboard/records/${c.id}`)} />
          </div>
          <div className="mt-6 pt-5 border-t border-line">
            <MatterLinks who={{ kind: "contact", id: self.id, name: self.name }} matters={matters} title="Matters" />
          </div>
        </>
      )}
    </div>
  );
}
