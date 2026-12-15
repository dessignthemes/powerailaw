"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ClipboardList, Loader2, Sparkles, FileSearch, Contact, CheckCircle2, Plus, X, Split, Users, Mail, Phone } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { normCompany, normPerson, samePersonLoose } from "@/lib/contacts/names";
import type { Contact as ContactCard } from "@/lib/records/contactTypes";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import {
  layoutFor,
  estimateToClose,
  money,
  REFERRAL_TYPES,
  MAX_PARTIES,
  PARTY_RELATIONS,
  VESTING_OPTIONS,
  VESTING_KEY,
  partyCount,
  partyPeople,
  partyPrefix,
  extraFields,
  splitChanges,
  splitPartyNames,
  type DetailField,
  type MatterDetails,
  type PartySide,
} from "@/lib/matters/details";
import type { Matter } from "@/components/NewMatterModal";
import type { KeyDatesApi } from "@/components/matters/KeyDatesCard";


const asMoney = (v: string) => {
  const n = Number(v.replace(/[^\d.]/g, ""));
  return /\d/.test(v) && Number.isFinite(n) ? money(n) : v;
};

// Which fields look people and companies up in Contacts while you type.
type Suggest = "person" | "company" | "any";
const COMPANY_KEYS = new Set(["titleCompany", "lender", "inspector", "surveyor", "settlementAgent"]);
function suggestFor(key: string): Suggest | null {
  if (key.endsWith("Names")) return "any";
  if (key.endsWith("Staff") || key.endsWith("Team")) return "person";
  if (key.endsWith("Name")) return "person";
  if (key.endsWith("Firm") || COMPANY_KEYS.has(key)) return "company";
  return null;
}
// Where a section's main person works (for the people in the Lender and Title company sections).
const COMPANY_OF: Record<string, string> = { loanOfficer: "lender", titleContact: "titleCompany" };

// Names in Details that are already in Contacts (or are client cards) become
// links to their card: boxed when you point at them.
type Known = { href: string; name: string; person: string; company: string };
type NameLink = { text: string; href: string | null };
function linksFor(value: string, f: DetailField, known: Known[]): NameLink[] | null {
  const kind = suggestFor(f.key);
  if (!kind || !value.trim() || !known.length) return null;
  const pieces = f.kind === "names" ? value.split(/(,\s*)/) : [value];
  let any = false;
  const out = pieces.map((text) => {
    if (/^,\s*$/.test(text) || !text.trim()) return { text, href: null };
    const p = normPerson(text);
    const c = normCompany(text);
    const hit =
      known.find((k) => (kind !== "company" && p && k.person === p) || (kind !== "person" && c && k.company === c)) ??
      (kind !== "company" && p ? known.find((k) => k.person && samePersonLoose(k.person, p)) : undefined);
    if (hit) any = true;
    return { text, href: hit?.href ?? null };
  });
  return any ? out : null;
}

export type ContactHit = { id: string; kind: string; name: string; email: string | null; phone: string | null; company: string; category: string; type: string };
// The role a section's people get on the matter's contacts (see detailsSync).
const SECTION_ROLES: Record<string, RegExp> = {
  buyer: /^buyer( \(our client\))?$/i,
  seller: /^seller( \(our client\))?$/i,
  client: /^client$/i,
  other: /^other (party|side's attorney( \(staff\))?)$/i,
  referral: /^referred by$/i,
  buyerAgent: /^buyer's realtor$/i,
  listingAgent: /^listing agent$/i,
  buyerAttorney: /^buyer's attorney( \(staff\))?$/i,
  sellerAttorney: /^seller's attorney( \(staff\))?$/i,
  closing: /^settlement agent$/i,
  lender: /^(lender|loan officer|lender's team)$/i,
  title: /^(title company|title officer|title company team)$/i,
  more: /^(inspector|surveyor)$/i,
};
type Linked = { targetId: string; kind: "contact" | "client"; name: string; role: string };
// "People we deal with" on a company / estate / trust / firm card on this matter.
type CardPeople = { kind: "client" | "contact"; id: string; name: string; role: string; matterClient: boolean; href: string; people: { id: string; name: string; role: string; email: string; phone: string; cell: string; notes: string }[] };

// Parties, property and contract figures for the matter type (purchase: our client
// is the buyer; sale: the seller). Filled from documents by the AI, editable by hand.
export default function MatterDetailsPanel({ matter, keyDates, wide = false }: { matter: Matter; keyDates: KeyDatesApi; wide?: boolean }) {
  const { refreshAll, clients } = useWorkspaceData();
  const { layout } = layoutFor(matter);
  const router = useRouter();
  const [details, setDetails] = useState<MatterDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const extractedAt = keyDates.data?.state.extractedAt ?? null;
  const cash = !!keyDates.data?.state.dates.mortgage?.na;

  // Loaded again after the documents are read (the AI fills empty fields).
  useEffect(() => {
    let live = true;
    fetch(`/api/matters/${matter.id}/details`)
      .then(async (res) => {
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d?.error ?? "Something went wrong. Please try again.");
        if (d.clientAssigned) refreshAll(); // the matter's Client was just set from its Details
        return (d.details ?? {}) as MatterDetails;
      })
      .then((d) => live && (setDetails(d), setError(null)))
      .catch((e: Error) => live && (setError(e.message), setDetails({})));
    return () => {
      live = false;
    };
  }, [matter.id, extractedAt, matter.clientId, refreshAll]);

  // Who from Contacts is on this matter (to show "In Contacts" on each section).
  const [linked, setLinked] = useState<Linked[]>([]);
  const [linkTick, setLinkTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/matters/${matter.id}/contacts`)
      .then((r) => (r.ok ? r.json() : { contacts: [] }))
      .then((d) => live && setLinked((d.contacts ?? []) as Linked[]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matter.id, linkTick, extractedAt]);

  // Everyone in Contacts (and the client cards), to turn names here into links.
  const [cards, setCards] = useState<ContactCard[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/contacts")
      .then((r) => (r.ok ? r.json() : { contacts: [] }))
      .then((d) => live && setCards((d.contacts ?? []) as ContactCard[]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matter.id, linkTick]);
  // The people on the matter's company / estate / firm cards (e.g. the estate's executrix), shown under that party.
  const [cardPeople, setCardPeople] = useState<CardPeople[]>([]);
  useEffect(() => {
    let live = true;
    fetch(`/api/matters/${matter.id}/card-people`)
      .then((r) => (r.ok ? r.json() : { cards: [] }))
      .then((d) => live && setCardPeople((d.cards ?? []) as CardPeople[]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matter.id, linkTick, matter.clientId]);
  // The cards whose people belong in a section: our client in its "(our client)" section; others by their role on
  // the matter, or by their name appearing in the section.
  function cardsFor(sec: { id: string; title: string; fields: DetailField[] }, d: MatterDetails) {
    const ours = /our client/i.test(sec.title) || sec.id === "client";
    const re = SECTION_ROLES[sec.id];
    const names = sec.fields.map((f) => normCompany(d[f.key]?.value ?? "")).filter(Boolean);
    return cardPeople.filter((c) => (c.matterClient ? ours : (re && re.test(c.role.trim())) || names.includes(normCompany(c.name))));
  }
  function peopleBlock(list: CardPeople[]) {
    if (!list.length) return null;
    return list.map((c) => (
      <div key={`${c.kind}:${c.id}`} className="mt-2 rounded-xl border border-line bg-[#FAFAF9] p-3 flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <Users size={13} className="text-muted" />
          <span className="text-[12.5px] font-semibold truncate">People at {c.name}</span>
          <Link href={c.href} className="ml-auto text-[12px] text-muted hover:text-ink underline underline-offset-2 flex-shrink-0" title="Add, change or remove people on the card; every matter shows them">
            Edit on card
          </Link>
        </div>
        {c.people.map((p) => (
          <div key={p.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px]">
            <span className="font-medium">{p.name}</span>
            {p.role && <span className="text-muted">{p.role}</span>}
            {p.email && (
              <a href={`mailto:${p.email}`} className="flex items-center gap-1 text-muted hover:text-ink">
                <Mail size={11} /> {p.email}
              </a>
            )}
            {(p.cell || p.phone) && (
              <a href={`tel:${(p.cell || p.phone).replace(/[^\d+]/g, "")}`} className="flex items-center gap-1 text-muted hover:text-ink">
                <Phone size={11} /> {p.cell || p.phone}
                {p.cell && p.phone ? ` · ${p.phone}` : ""}
              </a>
            )}
            {p.notes && <span className="basis-full text-[12px] text-muted">{p.notes}</span>}
          </div>
        ))}
      </div>
    ));
  }
  const known = useMemo<Known[]>(() => {
    const out: Known[] = [];
    for (const c of clients) out.push({ href: `/dashboard/client-intake?card=${c.id}`, name: c.name, person: normPerson(c.name), company: normCompany(c.name) });
    for (const c of cards) {
      const href = `/dashboard/records?contact=${c.id}`;
      out.push({ href, name: c.name, person: c.kind === "person" ? normPerson(c.name) : "", company: c.kind === "person" ? "" : normCompany(c.name) });
      if (c.kind !== "person" && c.shortName) out.push({ href, name: c.name, person: "", company: normCompany(c.shortName) });
    }
    return out.filter((k) => k.person || k.company);
  }, [clients, cards]);

  async function saveMany(values: Record<string, string>) {
    try {
      const res = await fetch(`/api/matters/${matter.id}/details`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "Something went wrong. Please try again.");
      setDetails((d.details ?? {}) as MatterDetails);
      setError(null);
      setLinkTick((t) => t + 1); // the save also links people to Contacts
      // Our client was linked or made: the matter's Client (next to Status) changed.
      if (d.contacts && (d.contacts.created || d.contacts.linked)) refreshAll();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const save = (key: string, value: string) => saveMany({ [key]: value });

  // A contact picked from the suggestions: its name, plus its email, phone and company where empty.
  function pick(f: DetailField, c: ContactHit, current: string) {
    const d = details ?? {};
    const empty = (k: string) => !d[k]?.value;
    const values: Record<string, string> = {};
    if (f.kind === "names") {
      const parts = current.split(",").map((x) => x.trim()).filter(Boolean);
      parts.pop();
      values[f.key] = [...parts, c.name].join(", ");
      const prefix = f.key.slice(0, -5);
      if (!parts.length && f.key.endsWith("Names")) {
        if (c.email && empty(`${prefix}Email`)) values[`${prefix}Email`] = c.email;
        if (c.phone && empty(`${prefix}Phone`)) values[`${prefix}Phone`] = c.phone;
      }
    } else if (f.key.endsWith("Name")) {
      const prefix = f.key.slice(0, -4);
      values[f.key] = c.name;
      if (c.email && empty(`${prefix}Email`)) values[`${prefix}Email`] = c.email;
      if (c.phone && empty(`${prefix}Phone`)) values[`${prefix}Phone`] = c.phone;
      // The person's company goes in the section's company box (law firm, brokerage, lender, title company).
      const firmKey = COMPANY_OF[prefix] ?? `${prefix}Firm`;
      if (c.company && empty(firmKey) && layout.some((sec) => sec.fields.some((x) => x.key === firmKey))) values[firmKey] = c.company;
    } else values[f.key] = c.name;
    void saveMany(values);
  }

  // Look everyone in Details up in Contacts (fills blanks, adds who's missing).
  const [matching, setMatching] = useState(false);
  const [matchNote, setMatchNote] = useState<string | null>(null);
  async function matchContacts() {
    setMatching(true);
    setMatchNote(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}/details`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "contacts" }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "Something went wrong. Please try again.");
      setDetails(d.details ?? {});
      refreshAll(); // the matter's Client may have been set
      const r = d.contacts as { created: number; matched: number; linked: number; filled: number };
      const parts = [
        r.matched ? `${r.matched} found in Contacts` : "",
        r.created ? `${r.created} added to Contacts` : "",
        r.filled ? `${r.filled} ${r.filled === 1 ? "detail" : "details"} filled from contact cards` : "",
        r.linked ? `${r.linked} put on this matter's contacts` : "",
      ].filter(Boolean);
      setMatchNote(parts.length ? `${parts.join(" · ")}.` : "Nothing new: everyone here is already in Contacts.");
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMatching(false);
    }
  }

  const filled = details ? Object.keys(details).length : 0;

  // One field row (the label can be changed, e.g. "Buyer 1" once there are two buyers).
  const row = (f: DetailField, d: MatterDetails, hint?: string) => (
    <FieldRow
      key={f.key}
      field={f}
      value={d[f.key]}
      hint={hint}
      onSave={(v) => void save(f.key, v)}
      suggest={suggestFor(f.key)}
      links={d[f.key] ? linksFor(d[f.key].value, f, known) : null}
      onPick={(c, current) => pick(f, c, current)}
    />
  );

  // Buyer 2, 3… / Seller 2, 3…: empty cards just added (not saved until something is typed).
  const [added, setAdded] = useState<Record<PartySide, number>>({ buyer: 1, seller: 1 });
  function removeParty(d: MatterDetails, side: PartySide, n: number, shown: number) {
    const who = d[`${partyPrefix(side, n)}Names`]?.value;
    if (who && !confirm(`Remove ${who} from this matter's ${side === "buyer" ? "buyers" : "sellers"}?`)) return;
    // The ones after it move up a number (Buyer 4 becomes Buyer 3…).
    const values: Record<string, string> = {};
    for (let i = n; i <= MAX_PARTIES; i++) {
      const to = extraFields(partyPrefix(side, i));
      const from = i < MAX_PARTIES ? extraFields(partyPrefix(side, i + 1)) : null;
      to.forEach((k, j) => {
        const v = from ? d[from[j]]?.value ?? "" : "";
        if (v !== (d[k]?.value ?? "")) values[k] = v;
      });
    }
    setAdded((a) => ({ ...a, [side]: Math.max(1, shown - 1) }));
    if (Object.keys(values).length) void saveMany(values);
  }
  function partyExtras(side: PartySide, d: MatterDetails) {
    const word = side === "buyer" ? "Buyer" : "Seller";
    const shown = Math.max(partyCount(d, side), added[side]);
    const split = splitChanges(d, side);
    const splitCount = Object.keys(split).length ? splitPartyNames(d[`${side}Names`]?.value ?? "").length : 0;
    const people = partyPeople(d, side);
    return (
      <>
        {splitCount > 0 && (
          <button
            type="button"
            onClick={() => void saveMany(split)}
            title={`Give each person in the ${word} box their own ${word.toLowerCase()} card, with their own email and phone`}
            className="self-start ml-[126px] flex items-center gap-1.5 bg-chip hover:bg-btn px-2.5 py-1 rounded-full text-[12px] font-medium transition-colors"
          >
            <Split size={12} strokeWidth={1.75} /> Split into {splitCount} {word.toLowerCase()}s
          </button>
        )}
        {Array.from({ length: shown - 1 }, (_, i) => i + 2).map((n) => {
          const p = partyPrefix(side, n);
          const [namesKey, emailKey, phoneKey, addressKey, relKey] = extraFields(p);
          const firstAddress = d[`${side}Address`]?.value ?? "";
          const same = !!firstAddress && (d[addressKey]?.value ?? "") === firstAddress;
          return (
            <div key={p} className="mt-2 rounded-xl border border-line bg-[#FAFAF9] p-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-semibold">
                  {word} {n}
                </span>
                <button type="button" onClick={() => removeParty(d, side, n, shown)} title={`Remove ${word} ${n}`} aria-label={`Remove ${word} ${n}`} className="text-muted hover:text-ink">
                  <X size={14} />
                </button>
              </div>
              {row({ key: namesKey, label: "Name", kind: "names", placeholder: "Full name" }, d)}
              {row({ key: emailKey, label: "Email", kind: "email" }, d)}
              {row({ key: phoneKey, label: "Phone", kind: "phone" }, d)}
              {row({ key: addressKey, label: "Current address" }, d)}
              {firstAddress && (
                <label className="ml-[126px] flex items-center gap-1.5 text-[12px] text-muted cursor-pointer select-none">
                  <input type="checkbox" checked={same} onChange={(e) => void save(addressKey, e.target.checked ? firstAddress : "")} />
                  Same address as {word} 1
                </label>
              )}
              <label className="grid grid-cols-[118px_1fr] items-center gap-2">
                <span className="text-[12px] text-muted truncate">Relationship to {word} 1</span>
                <select
                  value={d[relKey]?.value ?? ""}
                  onChange={(e) => void save(relKey, e.target.value)}
                  className="w-full min-w-0 bg-white border border-line rounded-lg px-2 py-1.5 text-[13px] outline-none"
                >
                  <option value="">Choose…</option>
                  {PARTY_RELATIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        })}
        {shown < MAX_PARTIES && (
          <button
            type="button"
            onClick={() => setAdded((a) => ({ ...a, [side]: shown + 1 }))}
            className="self-start mt-1 flex items-center gap-1.5 bg-chip hover:bg-btn px-2.5 py-1 rounded-full text-[12px] font-medium transition-colors"
          >
            <Plus size={12} strokeWidth={2} /> Add another {word.toLowerCase()}
          </button>
        )}
        {/* How co-buyers take title: matters for the deed, above all when they aren't married. */}
        {side === "buyer" && (people.length > 1 || shown > 1) && (
          <label className="mt-2 grid grid-cols-[118px_1fr] items-center gap-2">
            <span className="text-[12px] text-muted truncate" title="How will they take title">
              How will they take title
            </span>
            <select
              value={d[VESTING_KEY]?.value ?? ""}
              onChange={(e) => void save(VESTING_KEY, e.target.value)}
              className="w-full min-w-0 bg-white border border-line rounded-lg px-2 py-1.5 text-[13px] outline-none"
            >
              <option value="">Choose…</option>
              {VESTING_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        )}
      </>
    );
  }

  return (
    <div className="rounded-2xl overflow-hidden border border-line">
      <div className="flex flex-wrap items-center gap-2 bg-card-alt px-4 py-3">
        <ClipboardList size={14} strokeWidth={1.75} className="text-muted" />
        <span className="text-[14px] font-semibold">Details</span>
        {matter.matterNumber && <span className="text-[12.5px] text-muted">{matter.matterNumber}</span>}
        <button
          onClick={() => void matchContacts()}
          disabled={matching || !filled}
          title="Look up every person and company here in Contacts: fill empty fields from their cards, add anyone missing (under their company), and put them on this matter"
          className="ml-auto flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-2.5 py-1 rounded-full text-[12px] font-medium transition-colors"
        >
          {matching ? <Loader2 size={12} className="animate-spin" /> : <Contact size={12} strokeWidth={1.75} />}
          {matching ? "Matching…" : "Match with Contacts"}
        </button>
        <button
          onClick={() => void keyDates.refresh()}
          disabled={keyDates.reading}
          title="Read the matter's documents, emails, texts, phone logs and notes, and fill in what they say (fields you typed are kept)"
          className="flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-2.5 py-1 rounded-full text-[12px] font-medium transition-colors"
        >
          {keyDates.reading ? <Loader2 size={12} className="animate-spin" /> : <FileSearch size={12} strokeWidth={1.75} />}
          {keyDates.reading ? "Updating…" : "Update using AI"}
        </button>
      </div>
      {error && <div className="mx-4 mt-3 rounded-xl bg-[#FDF1E7] text-[#8A4B14] px-3 py-2 text-[12.5px]">{error}</div>}
      {matchNote && (
        <div className="mx-4 mt-3 rounded-xl bg-[#E8F6EE] text-[#1F7A4D] px-3 py-2 text-[12.5px] flex items-start gap-2">
          <span className="flex-1">{matchNote}</span>
          <button onClick={() => setMatchNote(null)} className="underline underline-offset-2">OK</button>
        </div>
      )}
      {details === null ? (
        <div className="p-4 text-[13px] text-muted flex items-center gap-2">
          <Loader2 size={13} className="animate-spin" /> Loading…
        </div>
      ) : (
        <div className={wide ? "p-4 grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-1" : "py-1"}>
          {filled === 0 && (
            <div className={`${wide ? "lg:col-span-2" : ""} px-4 py-2 text-[12.5px] text-muted`}>
              {layoutFor(matter).side ? "Upload the contract and attorney review letters" : "Upload this matter's documents"} (Documents tab), then click{" "}
              <b>Fill from documents</b>, or type the details in.
            </div>
          )}
          {layout.map((sec) => {
            const isCollapsed = collapsed[sec.id] ?? false;
            const count = sec.fields.filter((f) => details[f.key]).length;
            return (
              <div key={sec.id} className={wide ? "" : "border-t border-line first:border-t-0"}>
                <button
                  onClick={() => setCollapsed((c) => ({ ...c, [sec.id]: !isCollapsed }))}
                  className={`w-full flex items-center gap-1.5 text-left ${wide ? "py-2" : "px-4 py-2.5"}`}
                >
                  {isCollapsed ? <ChevronRight size={13} className="text-muted" /> : <ChevronDown size={13} className="text-muted" />}
                  <span className="text-[13px] font-semibold truncate">{sec.title}</span>
                  {(() => {
                    const re = SECTION_ROLES[sec.id];
                    const who = re ? linked.filter((l) => re.test(l.role.trim())) : [];
                    if (!who.length) return <span className="flex-1" />;
                    const first = who.find((w) => w.kind === "contact");
                    return (
                      <span className="flex-1 min-w-0 flex">
                        {/* (a span: the whole header row is already a button) */}
                        <span
                          role="link"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            router.push(first ? `/dashboard/records?contact=${first.targetId}` : "/dashboard/records");
                          }}
                          title={`Linked to Contacts: ${who.map((w) => w.name).join(", ")}. Click to open the contact card.`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#E8F6EE] text-[#1F7A4D] text-[11px] font-medium truncate max-w-full hover:underline cursor-pointer"
                        >
                          <CheckCircle2 size={11} /> In Contacts
                        </span>
                      </span>
                    );
                  })()}
                  <span className="text-[11.5px] text-muted">{count ? `${count}/${sec.fields.length}` : ""}</span>
                </button>
                {!isCollapsed && (
                  <div className={wide ? "pb-3 flex flex-col gap-1.5" : "px-4 pb-3 flex flex-col gap-1.5"}>
                    {sec.fields.map((f) => {
                      const side = sec.id === "buyer" || sec.id === "seller" ? (sec.id as PartySide) : null;
                      // "Buyer 1" once there's a Buyer 2.
                      const field = side && f.key === `${side}Names` && Math.max(partyCount(details, side), added[side]) > 1 ? { ...f, label: `${f.label} 1` } : f;
                      const hint =
                        f.key === "amountToClose" && !details[f.key]
                          ? (() => {
                              const est = estimateToClose(details);
                              return est ? `≈ ${est} (price − deposits − mortgage, before closing costs)` : undefined;
                            })()
                          : f.key === "mortgageAmount" && cash && !details[f.key]
                            ? "None: cash deal"
                            : undefined;
                      return row(field, details, hint);
                    })}
                    {(sec.id === "buyer" || sec.id === "seller") && partyExtras(sec.id as PartySide, details)}
                    {peopleBlock(cardsFor(sec, details))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// "Add email", "Add phone", "Add purchase price" … so empty boxes say what goes in them.
function addHint(f: DetailField) {
  if (f.kind === "email") return "Add email";
  if (f.kind === "phone") return "Add phone";
  if (f.kind === "money") return "$0.00";
  return `Add ${f.label.toLowerCase()}`;
}

function FieldRow({
  field,
  value,
  hint,
  onSave,
  suggest,
  onPick,
  links,
}: {
  field: DetailField;
  links?: NameLink[] | null;
  value?: { value: string; source?: string | null; manual?: boolean };
  hint?: string;
  onSave: (v: string) => void;
  suggest?: Suggest | null;
  onPick?: (c: ContactHit, current: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const shown = draft ?? value?.value ?? "";
  const linking = !!links && !focused && draft === null;
  const fromDocs = value && !value.manual && value.source && value.source !== "Client record";
  // Contacts that match what's being typed (after a short pause).
  const [hits, setHits] = useState<ContactHit[]>([]);
  const term = draft === null ? "" : field.kind === "names" ? draft.split(",").pop()!.trim() : draft.trim();
  useEffect(() => {
    if (!suggest || term.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/contacts/search?${new URLSearchParams({ q: term, ...(suggest === "any" ? {} : { kind: suggest }) })}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d) => live && setHits((d.results ?? []) as ContactHit[]))
        .catch(() => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term, suggest]);
  const showHits = !!suggest && draft !== null && term.length >= 2 && hits.length > 0;
  function commit() {
    if (draft === null) return;
    let v = draft.trim();
    if (field.kind === "money" && v) v = asMoney(v);
    setDraft(null);
    setHits([]);
    if (v !== (value?.value ?? "")) onSave(v);
  }
  return (
    <label className="group/field grid grid-cols-[118px_1fr] items-center gap-2">
      <span className="text-[12px] text-muted truncate" title={field.label}>
        {field.label}
      </span>
      <span className="relative flex items-center min-w-0">
        <input
          value={shown}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            commit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setDraft(null);
              setHits([]);
            }
          }}
          type={field.kind === "email" ? "email" : field.kind === "phone" ? "tel" : "text"}
          placeholder={hint ?? field.placeholder ?? addHint(field)}
          aria-label={field.label}
          autoComplete="off"
          list={field.key === "referralType" ? "lp-referral-types" : undefined}
          data-1p-ignore
          data-lpignore="true"
          className={`w-full min-w-0 bg-white border border-line hover:border-[#CECAC3] focus:border-[#BFBAB0] rounded-lg px-2.5 py-1.5 text-[13px] outline-none placeholder:text-muted-light transition-colors ${
            fromDocs ? "pr-6" : ""
          } ${linking ? "text-transparent" : ""}`}
        />
        {linking && (
          // The same text over the box, with names in Contacts as links (boxed when pointed at).
          // Clicking anywhere else still edits the field.
          <span className={`absolute inset-y-0 left-0 ${fromDocs ? "right-6" : "right-0"} flex items-center px-2.5 text-[13px] whitespace-pre overflow-hidden pointer-events-none`}>
            {links!.map((l, i) =>
              l.href ? (
                <Link
                  key={i}
                  href={l.href}
                  title="Open the contact card"
                  onClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto -ml-[5px] px-1 rounded-md border border-transparent group-hover/field:border-[#C9C6BF] group-hover/field:bg-[#F3F2F0] hover:!border-[#9C978E] hover:underline underline-offset-2 transition-colors"
                >
                  {l.text}
                </Link>
              ) : (
                <span key={i}>{l.text}</span>
              )
            )}
          </span>
        )}
        {field.key === "referralType" && (
          <datalist id="lp-referral-types">
            {REFERRAL_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        )}
        {fromDocs && (
          <span title={value.source === "Contacts" ? "From the contact card in Contacts" : `From ${value.source}`} className="absolute right-1.5 text-[#7C6CF2]">
            <Sparkles size={11} />
          </span>
        )}
        {showHits && (
          <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white rounded-xl border border-[#E8E6E2] p-1 max-h-[260px] overflow-y-auto">
            <div className="px-2.5 pt-1 pb-0.5 text-[10.5px] font-mono uppercase tracking-[0.1em] text-muted">In Contacts</div>
            {hits.map((c) => (
              <button
                key={c.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault(); // keep the typed text from being saved first
                  const current = draft ?? "";
                  setDraft(null);
                  setHits([]);
                  onPick?.(c, current);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#F3F2F0]"
              >
                <span className="block text-[13px] font-medium truncate">{c.name}</span>
                <span className="block text-[11.5px] text-muted truncate">
                  {[c.kind === "person" && c.company ? c.company : c.type, c.email, c.phone].filter(Boolean).join(" · ") || (c.kind === "person" ? "Person" : "Company")}
                </span>
              </button>
            ))}
          </div>
        )}
      </span>
    </label>
  );
}
