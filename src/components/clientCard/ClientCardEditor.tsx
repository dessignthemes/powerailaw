"use client";
import ClientRelated from "@/components/clientCard/ClientRelated";
import { pageBtnB } from "@/lib/ui";

import { useConflictCheck, ConflictRunButton, ConflictResultBar } from "@/components/conflicts/ConflictStrip";
import HeaderActions from "@/components/layout/HeaderActions";
import LeadPicker from "@/components/clientCard/LeadPicker";
import { profileFromLead } from "@/lib/clients/fromLead";
import { leadName, type Lead } from "@/lib/leads";
import ClickAway from "@/components/ClickAway";
import PortalButton from "@/components/clientCard/PortalButton";
import MatterLinks, { LinkToMatterModal } from "@/components/matters/MatterLinks";
import ClientAvatar from "@/components/clientCard/ClientAvatar";
import PortalView from "@/components/clientCard/PortalView";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Link2, Mail, MessageSquare, Phone, Plus, X, User, ChevronRight, ChevronDown, Loader2, Upload, FileText, Eye, EyeOff, Camera, FileSignature, ClipboardList, MoreHorizontal, Trash2, UserSearch, Users } from "lucide-react";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import SelectBox from "@/components/SelectBox";
import { uploadAnyDocument, versionDownloadUrl, UploadError } from "@/lib/pdf/upload";
import type { Doc } from "@/components/pdf/DocumentList";
import {
  APT_TYPES, CONTACT_KINDS, CONTACT_PREFERENCES, ENTITY_TYPES, PRACTICE_AREAS, RELATIONSHIP, TITLES, ageFrom, autoLetter, emptyProfile, personName, newPerson, normalizeProfile,
  personFullTitle, newContactPerson, rolesFor, type CardType, type ContactLine, type ContactPerson, type Person, type Profile,
  genderForTitle,
} from "@/lib/clients/card";

type Section = "person" | "contact" | "related" | "intake" | "details" | "address" | "notes" | "documents" | "mailings" | "matters" | "portal";

const input = "w-full border border-line rounded-lg px-3 py-2 text-[14px] bg-white outline-none focus:border-ink placeholder:text-muted/70";
const smallSelect = "border border-line rounded-lg px-2.5 py-2 text-[13.5px] bg-white outline-none focus:border-ink";

async function readJson(res: Response) {
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d?.error ?? `Request failed (${res.status})`), { code: d?.code });
  return d;
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 mt-7 mb-3 first:mt-0">
      <span className="text-[12px] font-semibold uppercase tracking-wide text-muted whitespace-nowrap">{children}</span>
      <span className="h-px bg-line flex-1" />
    </div>
  );
}
function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`grid grid-cols-[130px_1fr] items-center gap-3 min-w-0 ${wide ? "@3xl:col-span-2" : ""}`}>
      <span className="text-[13.5px] text-muted">{label}</span>
      {children}
    </label>
  );
}
function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div className="flex gap-1 border-b border-line mb-6">
      {items.map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`px-3.5 py-2 -mb-px border-b-2 text-[14px] font-medium ${value === k ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

function ContactLines({ lines, onChange }: { lines: ContactLine[]; onChange: (l: ContactLine[]) => void }) {
  return (
    <div className="grid gap-2">
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-[110px_1fr_28px] gap-2 items-center">
          <select value={l.kind} onChange={(e) => onChange(lines.map((x, j) => (j === i ? { ...x, kind: e.target.value as ContactLine["kind"] } : x)))} className={smallSelect} aria-label="Contact type">
            {CONTACT_KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
          <input
            value={l.value}
            onChange={(e) => onChange(lines.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
            type={l.kind === "Email" ? "email" : l.kind === "Web" ? "url" : l.kind === "Other" ? "text" : "tel"}
            placeholder={l.kind === "Email" ? "name@example.com" : l.kind === "Web" ? "https://" : ""}
            className={input}
          />
          <button type="button" onClick={() => onChange(lines.filter((_, j) => j !== i))} className="text-muted hover:text-red-700" aria-label="Remove line">
            <X size={14} />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...lines, { kind: "Phone", value: "" }])} className="text-[13px] font-medium text-muted hover:text-ink flex items-center gap-1 justify-self-start mt-1">
        <Plus size={13} /> Add line
      </button>
    </div>
  );
}

async function shrinkPhoto(file: File) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

// mode "contact": the same card for a contact who isn't a client (realtor, attorney,
// title officer, the other side…): saved to Contacts, without the client-only parts
// (intake, documents, mailings, client portal, conflict check), with contactPanel as
// its "Contact type" section.
export default function ClientCardEditor({ id, onClose, onSaved, importLeadId = null, mode = "client", contactPanel }: { id: string | null; onClose: () => void; onSaved: (id: string) => void; importLeadId?: string | null; mode?: "client" | "contact"; contactPanel?: (name: string) => React.ReactNode }) {
  const isContact = mode === "contact";
  const api = isContact ? "/api/contact-cards" : "/api/client-cards";
  const { matters, refreshAll, updateMatter } = useWorkspaceData();
  const [cardId, setCardId] = useState<string | null>(id);
  const [cardType, setCardType] = useState<CardType>("person");
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [saved, setSaved] = useState<string>(() => JSON.stringify({ t: "person", p: emptyProfile() }));
  const [loaded, setLoaded] = useState(id === null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<Section>("person");
  const [personId, setPersonId] = useState<string>(() => profile.people[0].id);
  const [templates, setTemplates] = useState(false);
  const [docBusy, setDocBusy] = useState<null | "intake">(null);
  const [engagementOpen, setEngagementOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    fetch(`${api}/${id}`)
      .then(readJson)
      .then(({ card, templates: t }) => {
        if (cancelled) return;
        setTemplates(!!t);
        const p = normalizeProfile(card.profile);
        setCardType(card.cardType);
        setProfile(p);
        setPersonId(p.people[0].id);
        setSaved(JSON.stringify({ t: card.cardType, p }));
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const dirty = JSON.stringify({ t: cardType, p: profile }) !== saved;
  const person = profile.people.find((p) => p.id === personId) ?? profile.people[0];
  const letter = useMemo(() => autoLetter(cardType, profile), [cardType, profile]);
  const name = cardType === "company" ? profile.company.name || "New company" : personFullTitle(profile.people[0]) || (isContact ? "New contact" : "New client");
  const contactLines = cardType === "company" ? profile.company.contacts : profile.people.flatMap((p) => p.contacts);
  const firstEmail = contactLines.find((l) => l.kind === "Email" && l.value.trim())?.value.trim();
  const firstPhone = contactLines.find((l) => (l.kind === "Cell" || l.kind === "Phone") && l.value.trim())?.value.trim();

  const setP = (fn: (p: Profile) => Profile) => setProfile((p) => fn(structuredClone(p)));
  const setPerson = (patch: Partial<Person>) => setP((p) => ({ ...p, people: p.people.map((x) => (x.id === person.id ? { ...x, ...patch } : x)) }));

  // The latest values, for auto-save and for saving when leaving the page.
  const live = useRef({ cardType, profile, cardId, dirty: false, saving: false });
  const hasName = cardType === "company" ? !!profile.company.name.trim() : profile.people.some((p) => p.first.trim() || p.last.trim());
  useEffect(() => {
    live.current = { cardType, profile, cardId, dirty: JSON.stringify({ t: cardType, p: profile }) !== saved, saving };
  });
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [autoSaving, setAutoSaving] = useState(false);

  const bodyFor = (t: CardType, pr: Profile) => {
    const p = structuredClone(pr);
    const l = autoLetter(t, p);
    if (p.letter.titleAuto) p.letter.title = l.title;
    if (p.letter.dearAuto) p.letter.dear = l.dear;
    return JSON.stringify({ cardType: t, profile: p });
  };

  async function save(auto = false): Promise<string | null> {
    if (live.current.saving) return live.current.cardId;
    setSaving(true);
    if (auto) setAutoSaving(true);
    if (!auto) setError(null);
    const sentType = cardType;
    const sent = JSON.stringify(profile);
    try {
      const { card } = await fetch(cardId ? `${api}/${cardId}` : api, {
        method: cardId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyFor(cardType, profile),
      }).then(readJson);
      const np = normalizeProfile(card.profile);
      setCardId(card.id);
      // Typing that happened while saving is kept (saved again on the next auto-save).
      if (JSON.stringify(live.current.profile) === sent && live.current.cardType === sentType) setProfile(np);
      setSaved(JSON.stringify({ t: card.cardType, p: np }));
      setSavedAt(new Date());
      if (auto) setError(null);
      refreshAll();
      onSaved(card.id);
      return card.id as string;
    } catch (e) {
      setError(auto ? `Auto-save didn't work: ${(e as Error).message}` : (e as Error).message);
      return null;
    } finally {
      setSaving(false);
      setAutoSaving(false);
    }
  }

  // Auto-save 10 seconds after the last change (a new client once it has a name).
  useEffect(() => {
    if (!loaded || !hasName) return;
    if (JSON.stringify({ t: cardType, p: profile }) === saved) return;
    const t = setTimeout(() => void save(true), 10_000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardType, profile, saved, loaded, hasName]);

  // Leaving the page with unsaved changes: save them on the way out (closing the tab asks first).
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (live.current.dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      const l = live.current;
      const named = l.cardType === "company" ? !!l.profile.company.name.trim() : l.profile.people.some((p) => p.first.trim() || p.last.trim());
      if (l.dirty && named && !l.saving) {
        void fetch(l.cardId ? `${api}/${l.cardId}` : api, {
          method: l.cardId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: bodyFor(l.cardType, l.profile),
          keepalive: true,
        }).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Documents are filled from the saved card, so unsaved changes are saved first.
  async function makeDocument(kind: "intake" | "engagement", extra: Record<string, string> = {}): Promise<{ blob: Blob; filename: string } | null> {
    const id = dirty || !cardId ? await save() : cardId;
    if (!id) return null;
    const res = await fetch(`/api/client-cards/${id}/document`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, ...extra }) });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d?.error ?? "The document couldn't be created.");
    }
    const filename = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `${kind}.docx`;
    return { blob: await res.blob(), filename };
  }

  function download(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function intakeSheet() {
    setDocBusy("intake");
    setError(null);
    try {
      const out = await makeDocument("intake");
      if (out) download(out.blob, out.filename);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDocBusy(null);
    }
  }

  // Delete the client: their matters stay (no longer linked); their client portal access goes.
  const [moreOpen, setMoreOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  async function removeClient() {
    if (!cardId) return;
    const n = isContact ? 0 : matters.filter((m) => m.clientId === cardId).length;
    const msg = isContact
      ? `Delete ${name} from Contacts? They come off any matters they're on.\n\nThis can't be undone.`
      :
      `Delete ${name}? This removes the client card and their client portal access.` +
      (n ? `\n\nTheir ${n} ${n === 1 ? "matter stays" : "matters stay"} in LawPower, no longer linked to a client.` : "") +
      "\n\nThis can't be undone.";
    if (!confirm(msg)) return;
    setDeleting(true);
    setError(null);
    try {
      const r = isContact
        ? await fetch(`/api/contacts/${cardId}`, { method: "DELETE" })
        : await fetch("/api/clients", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [cardId] }) });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d?.error ?? (isContact ? "The contact couldn't be deleted." : "The client couldn't be deleted."));
      }
      live.current.dirty = false; // nothing to save on the way out
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  function cancel() {
    if (dirty && !confirm("Discard your changes to this card?")) return;
    live.current.dirty = false; // discarded: don't save on the way out
    onClose();
  }

  const nav: [Section, string][] = isContact
    ? [
        ["contact", "Contact type"],
        ["details", "Details"],
        ["address", "Address"],
        ["notes", "Notes & Other"],
      ]
    : [
    ["intake", "Intake"],
    ["details", "Details"],
    ["address", "Address"],
    ["notes", "Notes & Other"],
    ["related", "Related people"],
    ["documents", "Documents"],
    ["mailings", "Mailings"],
    ["matters", "Matters"],
    ["portal", "Client portal"],
  ];

  // Potential leads: pour a lead's answers into this card; once the card is saved, the lead becomes "Client".
  const [leadPickerOpen, setLeadPickerOpen] = useState(false);
  const [importedLead, setImportedLead] = useState<Lead | null>(null);
  const leadLinked = useRef<string | null>(null);
  const importLead = (lead: Lead) => {
    const next = profileFromLead(cardType, profile, lead);
    setCardType(next.cardType);
    setProfile(next.profile);
    setImportedLead(lead);
    setNotice(`Filled in from ${leadName(lead)}'s intake form. Check the details; the card saves by itself.`);
  };
  const autoImported = useRef(false);
  useEffect(() => {
    if (!importLeadId || autoImported.current || !loaded) return;
    autoImported.current = true;
    fetch(`/api/leads/${importLeadId}`)
      .then(readJson)
      .then((d: { lead: Lead }) => importLead(d.lead))
      .catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importLeadId, loaded]);
  useEffect(() => {
    if (!importedLead || !cardId || leadLinked.current === importedLead.id) return;
    leadLinked.current = importedLead.id;
    void fetch(`/api/leads/${importedLead.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "converted", clientId: cardId }) }).catch(() => undefined);
  }, [importedLead, cardId]);

  // Conflict check: the button is in the top bar, the result on the card.
  const conflict = useConflictCheck(isContact ? null : cardId, cardType === "company" ? [profile.company.name] : profile.people.map((p) => [p.first, p.middle, p.last].filter(Boolean).join(" ")));
  const conflictReady = !dirty && !autoSaving && (cardType === "company" ? profile.company.name.trim().length > 1 : profile.people.some((p) => p.first.trim() && p.last.trim()));

  if (!loaded) return <div className="bg-white rounded-[22px] m-2 py-16 text-center text-[14px] text-muted shadow-[0_0_0_7px_#F3F2F0,0_0_0_8px_#E8E6E2]">{isContact ? "Loading the contact card…" : "Loading the client card…"}</div>;

  return (
    // Widget / pop-up style: white inside, a soft grey-blue frame around it.
    <div className="bg-white rounded-[22px] overflow-hidden m-2 shadow-[0_0_0_7px_#F3F2F0,0_0_0_8px_#E8E6E2]">
      {/* Header */}
      <div className="flex items-center gap-4 px-6 py-5 border-b border-[#F1F0ED] bg-white flex-wrap">
        <button onClick={cancel} className="w-9 h-9 rounded-full hover:bg-chip flex items-center justify-center text-muted hover:text-ink" aria-label={isContact ? "Back to contacts" : "Back to clients"}>
          <ArrowLeft size={18} />
        </button>
        <ClientAvatar name={name} company={cardType === "company"} src={profile.photo} size={56} />
        <div className="flex-1 min-w-[200px]">
          <div className="text-[24px] font-semibold leading-tight">{name}</div>
          <div className="text-[13px] text-muted">
            {cardType === "company" ? "Company" : `People (${profile.people.length})`}
            {autoSaving
              ? " · Saving…"
              : dirty
                ? hasName
                  ? " · unsaved changes (auto-saves in a few seconds)"
                  : " · auto-save starts once there's a name"
                : savedAt
                  ? ` · Saved ${savedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                  : ""}
          </div>
        </div>
        {/* Client portal, Intake sheet, Engagement agreement and the conflict check sit in the top bar. */}
        {!isContact && (
        <HeaderActions>
          <button onClick={() => setLeadPickerOpen(true)} className={pageBtnB}>
            <UserSearch size={14} /> Import from leads
          </button>
          <Link href="/dashboard/leads" className={pageBtnB}>
            <Users size={14} /> Potential Leads
          </Link>
          <PortalButton clientId={cardId} size="button" onOpen={() => setSection("portal")} />
          {templates && cardId && (
            <>
              <button onClick={intakeSheet} disabled={!!docBusy || saving} className={`${pageBtnB} disabled:opacity-50`}>
                {docBusy === "intake" ? <Loader2 size={14} className="animate-spin" /> : <ClipboardList size={14} />} Intake sheet
              </button>
              <button onClick={() => setEngagementOpen(true)} disabled={saving} className={`${pageBtnB} disabled:opacity-50`}>
                <FileSignature size={14} /> Engagement agreement
              </button>
            </>
          )}
          <ConflictRunButton state={conflict} ready={conflictReady} />
        </HeaderActions>
        )}
        <div className="flex gap-2">
          {[
            { icon: Mail, label: "Email", href: firstEmail ? `mailto:${firstEmail}` : null },
            { icon: MessageSquare, label: "Message", href: firstPhone ? `sms:${firstPhone.replace(/[^\d+]/g, "")}` : null },
            { icon: Phone, label: "Call", href: firstPhone ? `tel:${firstPhone.replace(/[^\d+]/g, "")}` : null },
          ].map((a) =>
            a.href ? (
              <a key={a.label} href={a.href} className="flex flex-col items-center gap-1 px-3 py-1.5 rounded-xl hover:bg-chip text-[12px] text-muted hover:text-ink">
                <a.icon size={18} strokeWidth={1.75} /> {a.label}
              </a>
            ) : (
              <span key={a.label} title={`Add ${a.label === "Email" ? "an email" : "a phone number"} first`} className="flex flex-col items-center gap-1 px-3 py-1.5 text-[12px] text-muted/50">
                <a.icon size={18} strokeWidth={1.75} /> {a.label}
              </span>
            )
          )}
          {cardId && (
            <div className="relative self-center">
              <button
                onClick={() => setMoreOpen((o) => !o)}
                aria-label="More actions"
                className="w-9 h-9 rounded-full bg-chip hover:bg-btn flex items-center justify-center transition-colors"
              >
                <MoreHorizontal size={16} strokeWidth={1.75} />
              </button>
              {moreOpen && (
                <>
                  <ClickAway onClose={() => setMoreOpen(false)} />
                  <div className="absolute right-0 top-[calc(100%+6px)] z-50 bg-white border border-line rounded-2xl p-1.5 w-[200px]">
                    <button
                      onClick={() => {
                        setMoreOpen(false);
                        void removeClient();
                      }}
                      disabled={deleting}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[14px] font-medium text-red-500 hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 size={14} strokeWidth={1.75} /> {isContact ? "Delete contact" : "Delete client"}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Conflict check result (run from the button in the top bar) */}
      {!isContact && <ConflictResultBar state={conflict} />}

      <div className="grid md:grid-cols-[250px_1fr] min-h-[560px]">
        {/* Left panel */}
        <aside className="border-r border-[#F1F0ED] bg-white p-4 flex flex-col gap-5">
          <div>
            <div className="text-[13px] font-semibold mb-1.5">Card type</div>
            <SelectBox label="Card type" value={cardType} onChange={(v) => { setCardType(v as CardType); setSection("person"); }}>
              <option value="person">People</option>
              <option value="company">Business, estate, trust or government</option>
            </SelectBox>
          </div>
          {cardType === "person" ? (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[13px] font-semibold">People ({profile.people.length})</span>
                {!isContact && (
                <button
                  onClick={() => { const np = newPerson(); setP((p) => ({ ...p, people: [...p.people, np] })); setPersonId(np.id); setSection("person"); }}
                  title="Add a person (spouse, co-client…)"
                  className="w-7 h-7 rounded-full hover:bg-line/60 flex items-center justify-center"
                  aria-label="Add person"
                >
                  <Plus size={16} />
                </button>
                )}
              </div>
              <div className="grid gap-1">
                {profile.people.map((p, i) => (
                  <div key={p.id} className={`flex items-center rounded-lg ${section === "person" && p.id === person.id ? "bg-[#F1F0EE]" : "hover:bg-[#F3F2F0]"}`}>
                    <button onClick={() => { setPersonId(p.id); setSection("person"); }} className="flex-1 text-left px-3 py-2 text-[13.5px] font-medium truncate">
                      {personFullTitle(p) || `Person ${i + 1}`}
                    </button>
                    {profile.people.length > 1 && (
                      <button
                        onClick={() => { if (confirm("Remove this person from the card?")) { setP((x) => ({ ...x, people: x.people.filter((y) => y.id !== p.id) })); setPersonId(profile.people.find((y) => y.id !== p.id)!.id); } }}
                        className="px-2 text-muted hover:text-red-700" aria-label="Remove person"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <button onClick={() => setSection("person")} className={`text-left rounded-lg px-3 py-2 text-[13.5px] font-medium ${section === "person" ? "bg-[#F1F0EE]" : "hover:bg-[#F3F2F0]"}`}>
              {profile.company.name || "Company details"}
            </button>
          )}
          <div className="border-t border-line pt-4">
            <div className="text-[13px] font-semibold mb-1.5">Card details</div>
            <div className="grid gap-0.5">
              {nav.map(([k, l]) => (
                <button key={k} onClick={() => setSection(k)} className={`flex items-center justify-between rounded-lg px-3 py-2 text-[13.5px] ${section === k ? "bg-[#F1F0EE] font-medium" : "hover:bg-[#F3F2F0]"}`}>
                  {l} <ChevronRight size={14} className="text-muted" />
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right panel */}
        <section className="@container bg-white p-6 md:p-8 min-w-0">
          {section === "person" && cardType === "person" && <PersonView person={person} setPerson={setPerson} photo={profile.photo} setPhoto={(ph) => setP((p) => ({ ...p, photo: ph }))} />}
          {section === "person" && cardType === "company" && <CompanyView profile={profile} setP={setP} photo={profile.photo} setPhoto={(ph) => setP((p) => ({ ...p, photo: ph }))} />}
          {section === "contact" && cardId && contactPanel?.(name)}
          {section === "related" && cardId && <ClientRelated clientId={cardId} name={name} isPerson={cardType === "person"} />}
          {section === "intake" && <IntakeView profile={profile} setP={setP} cardType={cardType} />}
          {section === "details" && <DetailsView cardType={cardType} profile={profile} setP={setP} person={person} setPerson={setPerson} auto={letter} />}
          {section === "address" && <AddressView profile={profile} setP={setP} />}
          {section === "notes" && <NotesView profile={profile} setP={setP} />}
          {section === "documents" && <DocumentsView clientId={cardId} matters={matters.filter((m) => m.clientId === cardId)} />}
          {section === "mailings" && <MailingsView clientId={cardId} dirty={dirty} />}
          {section === "matters" && (
            <MattersView
              clientId={cardId}
              clientName={name}
              matters={matters.filter((m) => m.clientId === cardId)}
              allMatters={matters}
              onMakeClient={(matterId) => {
                const m = matters.find((x) => x.id === matterId);
                if (m && cardId) updateMatter({ ...m, clientId: cardId });
              }}
            />
          )}
          {section === "portal" && <PortalView clientId={cardId} defaultEmail={firstEmail} defaultName={profile.people[0]?.first || name} />}
        </section>
      </div>

      {leadPickerOpen && (
        <LeadPicker
          onClose={() => setLeadPickerOpen(false)}
          onPick={(lead) => {
            setLeadPickerOpen(false);
            importLead(lead);
          }}
        />
      )}
      {engagementOpen && (
        <EngagementModal
          cardType={cardType}
          profile={profile}
          dear={profile.letter.dearAuto ? letter.dear : profile.letter.dear}
          matters={matters.filter((m) => m.clientId === cardId)}
          onClose={() => setEngagementOpen(false)}
          onCreate={async (opts, matterId) => {
            const out = await makeDocument("engagement", opts);
            if (!out) return;
            download(out.blob, out.filename);
            if (matterId) {
              await uploadAnyDocument(matterId, new File([out.blob], out.filename, { type: out.blob.type }));
              setNotice("Engagement agreement saved to the matter's Documents and downloaded.");
            } else setNotice("Engagement agreement downloaded.");
            setEngagementOpen(false);
          }}
        />
      )}

      {/* Footer */}
      <div className="flex items-center gap-3 px-6 py-4 border-t border-line bg-cream/60 flex-wrap">
        {error && <span className="text-[13px] text-red-700 mr-auto">{error}</span>}
        {!error && notice && <span className="text-[13px] text-green-700 mr-auto">{notice}</span>}
        <div className="ml-auto flex gap-2">
          <button onClick={cancel} disabled={saving} className="bg-chip hover:bg-btn px-5 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">Cancel</button>
          <button
            onClick={() => void save()}
            disabled={saving || (!dirty && !!cardId)}
            className="bg-btn hover:bg-btn-hover px-6 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving && <Loader2 size={14} className="animate-spin" />} {!dirty && cardId ? "Saved" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Sections ──────────────────────────────────────────────────────────────────────

function PhotoBox({ photo, setPhoto }: { photo: string | null; setPhoto: (p: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="w-[150px] h-[150px] rounded-xl border border-line bg-card-alt/50 relative overflow-hidden flex items-center justify-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <img src={photo} alt="" className="w-full h-full object-cover" /> : <User size={56} strokeWidth={1.25} className="text-muted/60" />}
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setPhoto(await shrinkPhoto(f)); }} />
      <button type="button" onClick={() => ref.current?.click()} className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-btn hover:bg-btn-hover flex items-center justify-center " aria-label="Add photo">
        <Camera size={16} />
      </button>
      {photo && (
        <button type="button" onClick={() => setPhoto(null)} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white/90 flex items-center justify-center" aria-label="Remove photo">
          <X size={13} />
        </button>
      )}
    </div>
  );
}

function PersonView({ person: p, setPerson, photo, setPhoto }: { person: Person; setPerson: (x: Partial<Person>) => void; photo: string | null; setPhoto: (p: string | null) => void }) {
  const [tab, setTab] = useState<"general" | "other" | "extra">("general");
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-3">Personal details</div>
      <Tabs value={tab} onChange={setTab} items={[["general", "General"], ["other", "Other"], ["extra", "Additional Fields"]]} />
      {tab === "general" && (
        <>
          <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
            <label className="grid grid-cols-[130px_96px_1fr] items-center gap-2">
              <span className="text-[13.5px] text-muted">First name</span>
              <select
                value={p.title}
                onChange={(e) => {
                  const title = e.target.value;
                  // Gender follows the title (Mr. → Male, Ms. → Female) unless someone picked it themselves.
                  const followsTitle = !p.gender || p.gender === genderForTitle(p.title);
                  setPerson(followsTitle ? { title, gender: genderForTitle(title) } : { title });
                }}
                className={smallSelect}
                aria-label="Title"
              >
                {TITLES.map((t) => <option key={t} value={t}>{t || "—"}</option>)}
              </select>
              <input value={p.first} onChange={(e) => setPerson({ first: e.target.value })} className={input} />
            </label>
            <Field label="Suffix"><input value={p.suffix} onChange={(e) => setPerson({ suffix: e.target.value })} placeholder="Jr., Sr., III, Esq." className={input} /></Field>
            <Field label="Middle name"><input value={p.middle} onChange={(e) => setPerson({ middle: e.target.value })} className={input} /></Field>
            <Field label="Gender">
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13.5px]">
                {(["Male", "Female", "Other"] as const).map((g) => (
                  <label key={g} className="flex items-center gap-1.5 whitespace-nowrap cursor-pointer"><input type="radio" checked={p.gender === g} onChange={() => setPerson({ gender: g })} className="accent-black" /> {g}</label>
                ))}
              </div>
            </Field>
            <Field label="Last name"><input value={p.last} onChange={(e) => setPerson({ last: e.target.value })} className={input} /></Field>
            <Field label="Relationship">
              <select value={p.relationship} onChange={(e) => setPerson({ relationship: e.target.value })} className={`${smallSelect} w-full`}>
                {RELATIONSHIP.map((r) => <option key={r} value={r}>{r || "—"}</option>)}
              </select>
            </Field>
            <Field label="Previous names"><input value={p.previousNames} onChange={(e) => setPerson({ previousNames: e.target.value })} className={input} /></Field>
          </div>
          <Heading>Contact</Heading>
          <div className="grid @xl:grid-cols-[1fr_150px] gap-8 items-start">
            <ContactLines lines={p.contacts} onChange={(contacts) => setPerson({ contacts })} />
            <PhotoBox photo={photo} setPhoto={setPhoto} />
          </div>
          <Heading>Birth / Death</Heading>
          <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
            <Field label="Date of birth">
              <div className="flex items-center gap-3">
                <input type="date" value={p.dob} onChange={(e) => setPerson({ dob: e.target.value })} className={input} />
                {p.dob && <span className="text-[12.5px] text-muted whitespace-nowrap">Age {ageFrom(p.dob, p.dod)}</span>}
              </div>
            </Field>
            <Field label="Place of birth"><input value={p.placeOfBirth} onChange={(e) => setPerson({ placeOfBirth: e.target.value })} className={input} /></Field>
            <Field label="Country of birth"><input value={p.countryOfBirth} onChange={(e) => setPerson({ countryOfBirth: e.target.value })} className={input} /></Field>
            <Field label="Nationality"><input value={p.nationality} onChange={(e) => setPerson({ nationality: e.target.value })} className={input} /></Field>
            <Field label="Date of death"><input type="date" value={p.dod} onChange={(e) => setPerson({ dod: e.target.value })} className={input} /></Field>
            <Field label="Place of death"><input value={p.placeOfDeath} onChange={(e) => setPerson({ placeOfDeath: e.target.value })} className={input} /></Field>
          </div>
        </>
      )}
      {tab === "other" && (
        <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
          <Field label="Occupation"><input value={p.occupation} onChange={(e) => setPerson({ occupation: e.target.value })} className={input} /></Field>
          <Field label="Employer"><input value={p.employer} onChange={(e) => setPerson({ employer: e.target.value })} className={input} /></Field>
          <Field label="Education"><input value={p.education} onChange={(e) => setPerson({ education: e.target.value })} placeholder="Highest level, school" className={input} /></Field>
          <Field label="Language"><input value={p.preferredLanguage} onChange={(e) => setPerson({ preferredLanguage: e.target.value })} placeholder="Preferred language" className={input} /></Field>
          <Field label="Driver's license"><input value={p.driversLicense} onChange={(e) => setPerson({ driversLicense: e.target.value })} className={input} /></Field>
          <Field label="SSN (last 4)">
            <input value={p.ssnLast4} onChange={(e) => setPerson({ ssnLast4: e.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" placeholder="1234" className={input} />
          </Field>
          <p className="@3xl:col-span-2 text-[12.5px] text-muted">Only the last 4 digits of a Social Security number are kept here, to limit sensitive data on file.</p>
        </div>
      )}
      {tab === "extra" && (
        <div className="grid gap-2">
          {p.extra.map((x, i) => (
            <div key={i} className="grid grid-cols-[200px_1fr_28px] gap-2">
              <input value={x.label} onChange={(e) => setPerson({ extra: p.extra.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)) })} placeholder="Field name" className={input} />
              <input value={x.value} onChange={(e) => setPerson({ extra: p.extra.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)) })} placeholder="Value" className={input} />
              <button type="button" onClick={() => setPerson({ extra: p.extra.filter((_, j) => j !== i) })} className="text-muted hover:text-red-700" aria-label="Remove field"><X size={14} /></button>
            </div>
          ))}
          {!p.extra.length && <p className="text-[13.5px] text-muted mb-1">Add any other details you track for this person.</p>}
          <button type="button" onClick={() => setPerson({ extra: [...p.extra, { label: "", value: "" }] })} className="bg-chip hover:bg-btn px-3.5 py-1.5 rounded-full text-[13px] font-medium justify-self-start flex items-center gap-1">
            <Plus size={13} /> Add field
          </button>
        </div>
      )}
    </div>
  );
}

function CompanyView({ profile, setP, photo, setPhoto }: { profile: Profile; setP: (fn: (p: Profile) => Profile) => void; photo: string | null; setPhoto: (p: string | null) => void }) {
  const c = profile.company;
  const set = (patch: Partial<Profile["company"]>) => setP((p) => ({ ...p, company: { ...p.company, ...patch } }));
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-5">Company details</div>
      <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
        <Field label="Company name"><input value={c.name} onChange={(e) => set({ name: e.target.value })} className={input} /></Field>
        <Field label="Legal name"><input value={c.legalName} onChange={(e) => set({ legalName: e.target.value })} placeholder="If different" className={input} /></Field>
        <Field label="Entity type">
          <select value={c.entityType} onChange={(e) => set({ entityType: e.target.value })} className={`${smallSelect} w-full`}>
            {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t || "—"}</option>)}
          </select>
        </Field>
        <Field label="EIN"><input value={c.ein} onChange={(e) => set({ ein: e.target.value })} placeholder="12-3456789" className={input} /></Field>
      </div>
      <Heading>Contact</Heading>
      <div className="grid @xl:grid-cols-[1fr_150px] gap-8 items-start">
        <ContactLines lines={c.contacts} onChange={(contacts) => set({ contacts })} />
        <PhotoBox photo={photo} setPhoto={setPhoto} />
      </div>
      <ContactPeople entityType={c.entityType} people={c.contactPeople ?? []} onChange={(contactPeople) => set({ contactPeople })} />
    </div>
  );
}

// The people the firm deals with at the business, estate, trust or agency.
function ContactPeople({ entityType, people, onChange }: { entityType: string; people: ContactPerson[]; onChange: (p: ContactPerson[]) => void }) {
  const roles = rolesFor(entityType);
  const heading =
    entityType === "Estate"
      ? "People for the estate (executor, administrator…)"
      : entityType === "Trust"
        ? "People for the trust (trustees…)"
        : entityType === "Government"
          ? "People at the agency"
          : "People we deal with";
  const setOne = (id: string, patch: Partial<ContactPerson>) => onChange(people.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const listId = `roles-${entityType || "company"}`;
  return (
    <div>
      <Heading>{heading}</Heading>
      <datalist id={listId}>
        {roles.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      {people.length === 0 && (
        <p className="text-[13.5px] text-muted mb-3">
          Add the {entityType === "Estate" ? "executor or administrator" : entityType === "Trust" ? "trustee" : entityType === "Government" ? "official or employee" : "president, owner or employee"} you work with,
          and how to reach them.
        </p>
      )}
      <div className="grid gap-3">
        {people.map((p, i) => (
          <div key={p.id} className="border border-line rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[13px] font-semibold">{p.name.trim() ? `${p.name}${p.role ? ` · ${p.role}` : ""}` : `Person ${i + 1}`}</span>
              <button
                onClick={() => {
                  if (!p.name.trim() || confirm(`Remove ${p.name} from this card?`)) onChange(people.filter((x) => x.id !== p.id));
                }}
                className="text-muted hover:text-red-700 w-7 h-7 rounded-full hover:bg-chip flex items-center justify-center"
                aria-label={`Remove ${p.name || `person ${i + 1}`}`}
              >
                <X size={14} />
              </button>
            </div>
            <div className="grid @3xl:grid-cols-2 gap-x-6 gap-y-3">
              <Field label="Name">
                <input value={p.name} onChange={(e) => setOne(p.id, { name: e.target.value })} placeholder="e.g. John Smith" className={input} />
              </Field>
              <Field label="Role">
                <input value={p.role} onChange={(e) => setOne(p.id, { role: e.target.value })} list={listId} placeholder={`e.g. ${roles[0]}`} className={input} />
              </Field>
              <Field label="Email">
                <input type="email" value={p.email} onChange={(e) => setOne(p.id, { email: e.target.value })} className={input} />
              </Field>
              <Field label="Phone">
                <input value={p.phone} onChange={(e) => setOne(p.id, { phone: e.target.value })} className={input} />
              </Field>
              <Field label="Cell">
                <input value={p.cell} onChange={(e) => setOne(p.id, { cell: e.target.value })} className={input} />
              </Field>
              <Field label="Notes">
                <input value={p.notes} onChange={(e) => setOne(p.id, { notes: e.target.value })} placeholder="e.g. signs on behalf of the company" className={input} />
              </Field>
            </div>
          </div>
        ))}
      </div>
      {people.length < 20 && (
        <button onClick={() => onChange([...people, newContactPerson()])} className="mt-3 flex items-center gap-1.5 bg-chip hover:bg-btn px-3.5 py-2 rounded-full text-[13px] font-medium">
          <Plus size={14} /> Add a person
        </button>
      )}
    </div>
  );
}

function DetailsView({ cardType, profile, setP, person, setPerson, auto }: {
  cardType: CardType; profile: Profile; setP: (fn: (p: Profile) => Profile) => void; person: Person; setPerson: (x: Partial<Person>) => void; auto: { title: string; dear: string };
}) {
  const l = profile.letter;
  const setL = (patch: Partial<Profile["letter"]>) => setP((p) => ({ ...p, letter: { ...p.letter, ...patch } }));
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-5">Details</div>
      {cardType === "person" ? (
        <>
          {profile.people.length > 1 && <div className="text-[13px] text-muted mb-2">Contact details for {personFullTitle(person) || "this person"}</div>}
          <ContactLines lines={person.contacts} onChange={(contacts) => setPerson({ contacts })} />
        </>
      ) : (
        <ContactLines lines={profile.company.contacts} onChange={(contacts) => setP((p) => ({ ...p, company: { ...p.company, contacts } }))} />
      )}
      <Heading>Letter</Heading>
      <div className="grid @3xl:grid-cols-2 gap-6">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[13.5px] text-muted">Letter title (address block)</span>
            <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={l.titleAuto} onChange={(e) => setL({ titleAuto: e.target.checked, title: e.target.checked ? l.title : auto.title })} className="accent-black" /> Auto</label>
          </div>
          <textarea value={l.titleAuto ? auto.title : l.title} readOnly={l.titleAuto} onChange={(e) => setL({ title: e.target.value })} rows={3} className={`${input} resize-none ${l.titleAuto ? "bg-card-alt/60" : ""}`} />
        </div>
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[13.5px] text-muted">Letter &quot;Dear&quot;</span>
            <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={l.dearAuto} onChange={(e) => setL({ dearAuto: e.target.checked, dear: e.target.checked ? l.dear : auto.dear })} className="accent-black" /> Auto</label>
          </div>
          <textarea value={l.dearAuto ? auto.dear : l.dear} readOnly={l.dearAuto} onChange={(e) => setL({ dear: e.target.value })} rows={3} className={`${input} resize-none ${l.dearAuto ? "bg-card-alt/60" : ""}`} />
          {cardType === "person" && (
            <div className="flex justify-end gap-4 mt-2 text-[13px]">
              {(["friendly", "formal"] as const).map((s) => (
                <label key={s} className="flex items-center gap-1.5 capitalize"><input type="radio" checked={l.style === s} onChange={() => setL({ style: s })} className="accent-black" /> {s}</label>
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="text-[12.5px] text-muted mt-3">Used when you draft letters to this client, for example &quot;Dear {l.dearAuto ? auto.dear || "…" : l.dear || "…"},&quot;.</p>
    </div>
  );
}

function AddressFields({ a, set }: { a: Profile["address"]["street"]; set: (patch: Partial<Profile["address"]["street"]>) => void }) {
  return (
    <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
      <Field label="Building name" wide><input value={a.building} onChange={(e) => set({ building: e.target.value })} className={input} /></Field>
      <Field label="Street" wide><input value={a.street} onChange={(e) => set({ street: e.target.value })} placeholder="123 Main St" className={input} /></Field>
      <label className="grid grid-cols-[130px_96px_1fr] items-center gap-2">
        <span className="text-[13.5px] text-muted">Apt / Suite</span>
        <select value={a.aptType} onChange={(e) => set({ aptType: e.target.value })} className={smallSelect} aria-label="Unit type">
          <option value="">—</option>
          {APT_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <input value={a.aptNo} onChange={(e) => set({ aptNo: e.target.value })} className={input} />
      </label>
      <Field label="Town / City"><input value={a.city} onChange={(e) => set({ city: e.target.value })} className={input} /></Field>
      <Field label="County"><input value={a.county} onChange={(e) => set({ county: e.target.value })} className={input} /></Field>
      <Field label="State"><input value={a.state} onChange={(e) => set({ state: e.target.value })} placeholder="NJ" className={input} /></Field>
      <label className="grid grid-cols-[130px_1fr_70px_1fr] items-center gap-2">
        <span className="text-[13.5px] text-muted">Zip code</span>
        <input value={a.zip} onChange={(e) => set({ zip: e.target.value })} inputMode="numeric" className={input} />
        <span className="text-[13.5px] text-muted text-right">ZIP+4</span>
        <input value={a.zip4} onChange={(e) => set({ zip4: e.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" className={input} />
      </label>
      <Field label="Country"><input value={a.country} onChange={(e) => set({ country: e.target.value })} className={input} /></Field>
      <Field label="Instructions" wide><input value={a.instructions} onChange={(e) => set({ instructions: e.target.value })} placeholder="Delivery or access instructions" className={input} /></Field>
    </div>
  );
}

function AddressView({ profile, setP }: { profile: Profile; setP: (fn: (p: Profile) => Profile) => void }) {
  const [tab, setTab] = useState<"street" | "po">("street");
  const [futureOpen, setFutureOpen] = useState(!!profile.address.future.street);
  const b = profile.address.poBox;
  const setBox = (patch: Partial<Profile["address"]["poBox"]>) => setP((p) => ({ ...p, address: { ...p.address, poBox: { ...p.address.poBox, ...patch } } }));
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-3">Address</div>
      <Tabs value={tab} onChange={setTab} items={[["street", "Street"], ["po", "P.O. Box"]]} />
      {tab === "street" ? (
        <>
          <AddressFields a={profile.address.street} set={(patch) => setP((p) => ({ ...p, address: { ...p.address, street: { ...p.address.street, ...patch } } }))} />
          <button type="button" onClick={() => setFutureOpen(!futureOpen)} className="flex items-center gap-2 mt-8 mb-3 text-[12px] font-semibold uppercase tracking-wide text-muted hover:text-ink">
            {futureOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Future address
          </button>
          {futureOpen && (
            <div className="grid gap-3">
              <Field label="Moving on">
                <input type="date" value={profile.address.future.from} onChange={(e) => setP((p) => ({ ...p, address: { ...p.address, future: { ...p.address.future, from: e.target.value } } }))} className={`${input} max-w-[220px]`} />
              </Field>
              <AddressFields a={profile.address.future} set={(patch) => setP((p) => ({ ...p, address: { ...p.address, future: { ...p.address.future, ...patch } } }))} />
            </div>
          )}
        </>
      ) : (
        <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
          <Field label="P.O. Box"><input value={b.box} onChange={(e) => setBox({ box: e.target.value })} className={input} /></Field>
          <Field label="Town / City"><input value={b.city} onChange={(e) => setBox({ city: e.target.value })} className={input} /></Field>
          <Field label="State"><input value={b.state} onChange={(e) => setBox({ state: e.target.value })} className={input} /></Field>
          <Field label="Zip code"><input value={b.zip} onChange={(e) => setBox({ zip: e.target.value })} className={input} /></Field>
          <Field label="Country"><input value={b.country} onChange={(e) => setBox({ country: e.target.value })} className={input} /></Field>
        </div>
      )}
    </div>
  );
}

function NotesView({ profile, setP }: { profile: Profile; setP: (fn: (p: Profile) => Profile) => void }) {
  const [show, setShow] = useState(false);
  const bank = profile.bank;
  const setBank = (patch: Partial<Profile["bank"]>) => setP((p) => ({ ...p, bank: { ...p.bank, ...patch } }));
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-3">Notes &amp; other</div>
      <textarea value={profile.notes} onChange={(e) => setP((p) => ({ ...p, notes: e.target.value }))} rows={10} placeholder="Enter your notes here…" className={`${input} resize-y`} />
      <Heading>Bank account</Heading>
      <div className="grid @2xl:grid-cols-3 gap-3">
        <label className="grid gap-1"><span className="text-[13px] text-muted">Routing no.</span><input value={bank.routing} onChange={(e) => setBank({ routing: e.target.value.replace(/\D/g, "").slice(0, 9) })} inputMode="numeric" className={input} /></label>
        <label className="grid gap-1">
          <span className="text-[13px] text-muted flex items-center justify-between">Account no.
            <button type="button" onClick={() => setShow(!show)} className="text-muted hover:text-ink" aria-label={show ? "Hide account number" : "Show account number"}>{show ? <EyeOff size={13} /> : <Eye size={13} />}</button>
          </span>
          <input value={bank.account} onChange={(e) => setBank({ account: e.target.value.replace(/[^\dA-Za-z-]/g, "").slice(0, 34) })} type={show ? "text" : "password"} autoComplete="off" className={input} />
        </label>
        <label className="grid gap-1"><span className="text-[13px] text-muted">Account name</span><input value={bank.name} onChange={(e) => setBank({ name: e.target.value })} className={input} /></label>
      </div>
      <div className="grid @2xl:grid-cols-3 gap-3 mt-3">
        <label className="grid gap-1"><span className="text-[13px] text-muted">Name of bank</span><input value={bank.institution} onChange={(e) => setBank({ institution: e.target.value })} className={input} /></label>
        <label className="grid gap-1"><span className="text-[13px] text-muted">Bank phone</span><input value={bank.phone} onChange={(e) => setBank({ phone: e.target.value })} type="tel" className={input} /></label>
        <label className="grid gap-1"><span className="text-[13px] text-muted">Bank address</span><input value={bank.address} onChange={(e) => setBank({ address: e.target.value })} className={input} /></label>
      </div>
      <p className="text-[12px] text-muted mt-2">Visible to members of your workspace. Only store bank details you need, for example for trust refunds or settlement payments.</p>
      <Heading>Other</Heading>
      <div className="flex gap-6 text-[13.5px]">
        <span className="text-muted">Label as</span>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={profile.labels.supplier} onChange={(e) => setP((p) => ({ ...p, labels: { ...p.labels, supplier: e.target.checked } }))} className="accent-black" /> Supplier</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={profile.labels.marketingConsent} onChange={(e) => setP((p) => ({ ...p, labels: { ...p.labels, marketingConsent: e.target.checked } }))} className="accent-black" /> Marketing consent</label>
      </div>
    </div>
  );
}

function SaveFirst({ what }: { what: string }) {
  return <div className="py-14 text-center text-[14px] text-muted">Save this card first to see its {what}.</div>;
}

type MatterLite = { id: string; title: string; status: string; category?: string | null; counterparty?: string | null };

function DocumentsView({ clientId, matters }: { clientId: string | null; matters: MatterLite[] }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matterId, setMatterId] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ids = matters.map((m) => m.id).join(",");
  const [shared, setShared] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!clientId) return;
    let live = true;
    fetch(`/api/client-portal/${clientId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => live && setShared(d ? new Set<string>(d.sharedDocumentIds) : null))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [clientId]);
  async function toggleShare(docId: string) {
    const on = !shared?.has(docId);
    setShared((s) => {
      const n = new Set(s ?? []);
      if (on) n.add(docId);
      else n.delete(docId);
      return n;
    });
    const res = await fetch(`/api/client-portal/documents/${docId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shared: on }) });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d?.error ?? "Couldn’t change sharing.");
      setShared((s) => {
        const n = new Set(s ?? []);
        if (on) n.delete(docId);
        else n.add(docId);
        return n;
      });
    }
  }
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    fetch("/api/documents")
      .then(readJson)
      .then((d) => !cancelled && setDocs((d.documents as Doc[]).filter((x) => ids.split(",").includes(x.matterId))))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [clientId, ids]);
  if (!clientId) return <SaveFirst what="documents" />;
  const target = matterId || matters[0]?.id || "";
  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const doc = (await uploadAnyDocument(target, file)) as Doc;
      setDocs((d) => [doc, ...(d ?? [])]);
    } catch (e) {
      setError(e instanceof UploadError ? e.message : "The upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="text-[13px] font-semibold uppercase tracking-wide text-muted">Documents</div>
        {matters.length > 0 && (
          <div className="flex items-center gap-2">
            {matters.length > 1 && (
              <select value={target} onChange={(e) => setMatterId(e.target.value)} className={smallSelect} aria-label="Matter for the upload">
                {matters.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </select>
            )}
            <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
            <button onClick={() => fileRef.current?.click()} disabled={busy} className="bg-chip hover:bg-btn px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 disabled:opacity-50">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Import document
            </button>
          </div>
        )}
      </div>
      {error && <div className="mb-3 text-[13px] text-red-700">{error}</div>}
      {matters.length === 0 ? (
        <div className="py-12 text-center text-[14px] text-muted">
          Documents are stored on a matter. <Link href="/dashboard/matters" className="underline underline-offset-2">Create a matter</Link> for this client to add documents.
        </div>
      ) : docs === null ? (
        <div className="py-12 text-center text-[14px] text-muted">Loading…</div>
      ) : docs.length === 0 ? (
        <div className="py-12 text-center text-[14px] text-muted">No documents yet.</div>
      ) : (
        <div className="border border-line rounded-xl overflow-hidden">
          <div className="grid grid-cols-[1fr_170px_100px_120px] gap-3 px-4 py-2 text-[12px] font-medium text-muted border-b border-line bg-card-alt/50">
            <span>Document name</span><span>Matter</span><span>Added</span><span>Client can see</span>
          </div>
          {docs.map((d) => {
            const on = !!shared?.has(d.id);
            return (
              <div key={d.id} className="grid grid-cols-[1fr_170px_100px_120px] gap-3 px-4 py-2.5 items-center text-[13.5px] border-b border-line last:border-0 hover:bg-chip/40">
                <button
                  onClick={async () => { const v = d.versions[0]; if (v) window.open(await versionDownloadUrl(v.id), "_blank", "noopener"); }}
                  className="flex items-center gap-2 truncate text-left"
                >
                  <FileText size={15} className="text-muted flex-shrink-0" /> <span className="truncate">{d.title}</span>
                </button>
                <span className="truncate text-muted">{matters.find((m) => m.id === d.matterId)?.title}</span>
                <span className="text-muted">{new Date(d.createdAt).toLocaleDateString()}</span>
                <button
                  role="switch"
                  aria-checked={on}
                  aria-label={`Show ${d.title} in the client portal`}
                  disabled={shared === null}
                  onClick={() => toggleShare(d.id)}
                  title={shared === null ? "Run the client portal database update first" : on ? "Shared in the client portal" : "Not shared"}
                  className="flex items-center gap-2 text-[12.5px] text-muted disabled:opacity-40"
                >
                  <span className={`relative w-8 h-[18px] rounded-full transition-colors ${on ? "bg-[#2F9E5A]" : "bg-btn-ring"}`}>
                    <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all ${on ? "left-[16px]" : "left-[2px]"}`} />
                  </span>
                  {on ? "Shared" : "Hidden"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MailingsView({ clientId, dirty }: { clientId: string | null; dirty: boolean }) {
  const [data, setData] = useState<{ emails: string[]; messages: { id: string; from: string; subject: string; date: string; snippet: string }[]; note?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    fetch(`/api/client-cards/${clientId}/mail`)
      .then(readJson)
      .then((d) => !cancelled && setData(d))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [clientId]);
  if (!clientId) return <SaveFirst what="mailings" />;
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-1">Mailings</div>
      <p className="text-[13px] text-muted mb-4">
        Emails with {data?.emails.length ? data.emails.join(", ") : "this client"} from your connected mailbox.{dirty ? " Save to include newly added addresses." : ""}
      </p>
      {error ? (
        <div className="text-[13px] text-red-700">{error}</div>
      ) : !data ? (
        <div className="py-12 text-center text-[14px] text-muted">Searching your mailbox…</div>
      ) : data.messages.length === 0 ? (
        <div className="py-12 text-center text-[14px] text-muted">{data.note ?? "No emails found with this client."}</div>
      ) : (
        <div className="border border-line rounded-xl overflow-hidden">
          {data.messages.map((m) => (
            <Link key={m.id} href="/dashboard/inbox" className="block px-4 py-3 border-b border-line last:border-0 hover:bg-chip/40">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13.5px] font-medium truncate">{m.subject || "(No subject)"}</span>
                <span className="text-[12px] text-muted whitespace-nowrap">{new Date(m.date).toLocaleDateString()}</span>
              </div>
              <div className="text-[12.5px] text-muted truncate">{m.from} · {m.snippet}</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function MattersView({
  clientId,
  clientName,
  matters,
  allMatters,
  onMakeClient,
}: {
  clientId: string | null;
  clientName: string;
  matters: MatterLite[];
  allMatters: { id: string; title: string; matterNumber?: string | null; status: string; clientId?: string | null }[];
  onMakeClient: (matterId: string) => void;
}) {
  const [archived, setArchived] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkKey, setLinkKey] = useState(0);
  if (!clientId) return <SaveFirst what="matters" />;
  const shown = matters.filter((m) => archived || !["Closed", "Not proceeding"].includes(m.status));
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="text-[13px] font-semibold uppercase tracking-wide text-muted">Matters</div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="accent-black" /> Include closed matters</label>
          <button onClick={() => setLinking(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-chip hover:bg-btn text-[12.5px] font-medium">
            <Link2 size={13} /> Link to a matter
          </button>
        </div>
      </div>
      {linking && (
        <LinkToMatterModal
          who={{ kind: "client", id: clientId, name: clientName }}
          matters={allMatters}
          onMakeClient={onMakeClient}
          onClose={() => setLinking(false)}
          onLinked={() => {
            setLinking(false);
            setLinkKey((k) => k + 1);
          }}
        />
      )}
      {shown.length === 0 ? (
        <div className="py-12 text-center text-[14px] text-muted">
          No {archived ? "" : "open "}matters for this client. Use <b>Link to a matter</b> above, or <Link href="/dashboard/matters" className="underline underline-offset-2">open Matters</Link> to create one.
        </div>
      ) : (
        <div className="border border-line rounded-xl overflow-hidden">
          <div className="grid grid-cols-[1fr_160px_180px_120px] gap-3 px-4 py-2 text-[12px] font-medium text-muted border-b border-line bg-card-alt/50">
            <span>Matter</span><span>Type</span><span>Other side</span><span>Status</span>
          </div>
          {shown.map((m) => (
            <Link key={m.id} href={`/dashboard/matters/${m.id}`} className="grid grid-cols-[1fr_160px_180px_120px] gap-3 px-4 py-2.5 text-[13.5px] border-b border-line last:border-0 hover:bg-chip/40">
              <span className="font-medium truncate">{m.title}</span>
              <span className="text-muted truncate">{m.category && m.category !== "None" ? m.category : "—"}</span>
              <span className="text-muted truncate">{m.counterparty || "—"}</span>
              <span><span className="text-[12px] px-2 py-0.5 rounded-full bg-card-alt border border-line">{m.status}</span></span>
            </Link>
          ))}
        </div>
      )}
      <div className="mt-8">
        <MatterLinks key={linkKey} who={{ kind: "client", id: clientId, name: clientName }} matters={allMatters} onMakeClient={onMakeClient} title="Also on these matters as a contact (co-client, seller, beneficiary…)" hideButton />
      </div>
    </div>
  );
}


function IntakeView({ profile, setP, cardType }: { profile: Profile; setP: (fn: (p: Profile) => Profile) => void; cardType: CardType }) {
  const it = profile.intake;
  const set = (patch: Partial<Profile["intake"]>) => setP((p) => ({ ...p, intake: { ...p.intake, ...patch } }));
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-5">Intake</div>
      <Heading>Reason for visit</Heading>
      <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
        <Field label="Referred by"><input value={it.referredBy} onChange={(e) => set({ referredBy: e.target.value })} placeholder="Person, website, ad…" className={input} /></Field>
        <Field label="Practice area">
          <select value={it.practiceArea} onChange={(e) => set({ practiceArea: e.target.value })} className={`${smallSelect} w-full`}>
            {PRACTICE_AREAS.map((a) => <option key={a} value={a}>{a || "—"}</option>)}
          </select>
        </Field>
      </div>
      <label className="grid gap-1.5 mt-3">
        <span className="text-[13.5px] text-muted">General description of why the client is here</span>
        <textarea value={it.reason} onChange={(e) => set({ reason: e.target.value })} rows={5} className={`${input} resize-y`} />
      </label>
      <Heading>Contact</Heading>
      <div className="grid gap-3">
        <Field label="Preference">
          <div className="flex flex-wrap items-center gap-4 text-[13.5px]">
            {CONTACT_PREFERENCES.filter(Boolean).map((c) => (
              <label key={c} className="flex items-center gap-1.5"><input type="radio" checked={it.contactPreference === c} onChange={() => set({ contactPreference: c })} className="accent-black" /> {c}</label>
            ))}
            {it.contactPreference === "Other" && <input value={it.contactPreferenceOther} onChange={(e) => set({ contactPreferenceOther: e.target.value })} placeholder="e.g. WhatsApp" className={`${input} max-w-[200px]`} />}
          </div>
        </Field>
        <Field label="Mailing address"><input value={it.mailingAddress} onChange={(e) => set({ mailingAddress: e.target.value })} placeholder="If different from the street address" className={input} /></Field>
      </div>
      {cardType === "person" && (
        <>
          <Heading>Family</Heading>
          <div className="grid @3xl:grid-cols-2 gap-x-8 gap-y-3">
            <Field label="Date of marriage"><input type="date" value={it.marriageDate} onChange={(e) => set({ marriageDate: e.target.value })} className={input} /></Field>
            <Field label="Children">
              <div className="flex gap-4 text-[13.5px]">
                {(["Yes", "No"] as const).map((c) => (
                  <label key={c} className="flex items-center gap-1.5"><input type="radio" checked={it.children === c} onChange={() => set({ children: c })} className="accent-black" /> {c}</label>
                ))}
              </div>
            </Field>
            {it.children === "Yes" && (
              <Field label="Names / ages" wide><input value={it.childrenDetails} onChange={(e) => set({ childrenDetails: e.target.value })} placeholder="Anna (12), Tom (9)" className={input} /></Field>
            )}
          </div>
          <p className="text-[12.5px] text-muted mt-3">
            Spouse details come from the second person on this card: add them with <span className="font-medium">+</span> next to People. Marital status, employment and education are on each person&apos;s card.
          </p>
        </>
      )}
    </div>
  );
}

function EngagementModal({ cardType, profile, dear, matters, onClose, onCreate }: {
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
