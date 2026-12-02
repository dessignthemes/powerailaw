"use client";

import { useEffect, useState } from "react";
import { Heart, Link2, Loader2, Search, X, UserPlus } from "lucide-react";
import SelectBox from "@/components/SelectBox";
import { LINK_LABEL, LINK_TYPES, type LinkType } from "@/lib/contacts/linkTypes";
import type { Contact } from "@/lib/records/contactTypes";

// "Related people" on a contact card: spouse, parent/child, sibling, business
// partner, assistant… Linked both ways, so the other card shows it too. People
// on a matter together with the same family name or address are suggested.

type Link = { relatedId: string; name: string; kind: string; email: string | null; phone: string | null; type: LinkType; note: string };
type Suggestion = { relatedId: string; name: string; reason: string };

export default function ContactRelationships({ contact, allContacts, onOpenContact }: { contact: Contact; allContacts: Contact[]; onOpenContact?: (c: Contact) => void }) {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [setupRequired, setSetupRequired] = useState(false);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<LinkType>(contact.kind === "person" ? "spouse" : "business_partner");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const take = (d: { links?: Link[]; suggestions?: Suggestion[]; setupRequired?: boolean; error?: string }) => {
    setLinks(d.links ?? []);
    setSuggestions(d.suggestions ?? []);
    setSetupRequired(!!d.setupRequired);
  };
  useEffect(() => {
    let live = true;
    fetch(`/api/contacts/${contact.id}/links`)
      .then((r) => (r.ok ? r.json() : { links: [] }))
      .then((d) => live && take(d))
      .catch(() => live && setLinks([]));
    return () => {
      live = false;
    };
  }, [contact.id]);

  async function call(method: "POST" | "DELETE", key: string, body?: { relatedId: string; type: LinkType }) {
    setBusy(key);
    setError(null);
    try {
      const url = method === "DELETE" ? `/api/contacts/${contact.id}/links?related=${encodeURIComponent(key)}` : `/api/contacts/${contact.id}/links`;
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "That didn't work. Please try again.");
      take(d);
      if (method === "POST") {
        setAdding(false);
        setQ("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Opened from a matter (no Contacts list at hand): search Contacts on the server.
  const [remote, setRemote] = useState<Contact[]>([]);
  const term = !allContacts.length && adding ? q.trim() : "";
  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/contacts/search?${new URLSearchParams({ q: term })}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d) => live && setRemote(((d.results ?? []) as { id: string; name: string; kind: string; email: string | null; phone: string | null }[]).map((x) => ({ ...x }) as unknown as Contact)))
        .catch(() => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term]);
  const pool = allContacts.length ? allContacts : remote;

  const linked = new Set((links ?? []).map((l) => l.relatedId));
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length
    ? pool.filter((c) => c.id !== contact.id && !linked.has(c.id) && words.every((w) => `${c.name} ${c.email ?? ""} ${c.phone ?? ""}`.toLowerCase().includes(w))).slice(0, 8)
    : [];
  const open = (id: string) => {
    const c = allContacts.find((x) => x.id === id);
    if (c) onOpenContact?.(c);
  };

  return (
    <div>
      <div className="text-[13px] font-medium mb-2 flex items-center gap-1.5">
        <Heart size={14} /> Related people{links ? ` · ${links.length}` : ""}
      </div>
      {setupRequired && (
        <div className="text-[12.5px] text-[#8A4B14] mb-2">Linking contacts needs a one-time database update (migration 0077) before it can be used.</div>
      )}
      {links === null ? (
        <div className="text-[12.5px] text-muted flex items-center gap-1.5">
          <Loader2 size={12} className="animate-spin" /> Loading…
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {links.length === 0 && !suggestions.length && <div className="text-[12.5px] text-muted">No one linked yet (spouse, family, business partner…).</div>}
          {links.map((l) => (
            <div key={l.relatedId} className="flex items-center gap-1 rounded-lg bg-[#F3F2F0] border border-[#EBEAE7] hover:bg-[#EFEEEB]">
              <button onClick={() => open(l.relatedId)} className="flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px]">
                <span className="truncate">
                  <span className="font-medium">{l.name}</span>
                  <span className="text-muted"> · {LINK_LABEL[l.type]}</span>
                  {l.note && <span className="text-muted"> ({l.note})</span>}
                </span>
                <span className="text-[12px] text-muted truncate">{[l.email, l.phone].filter(Boolean).join(" · ")}</span>
              </button>
              <button
                onClick={() => void call("DELETE", l.relatedId)}
                disabled={!!busy}
                title={`Unlink ${l.name} (both stay in Contacts)`}
                aria-label={`Unlink ${l.name}`}
                className="w-7 h-7 mr-1 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-white flex-shrink-0 disabled:opacity-50"
              >
                {busy === l.relatedId ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
              </button>
            </div>
          ))}
          {suggestions.map((s) => (
            <div key={`s-${s.relatedId}`} className="flex items-center gap-2 rounded-lg border border-dashed border-[#D6D3CC] px-3 py-1.5 text-[13px]">
              <span className="flex-1 min-w-0 truncate">
                Spouse? <span className="font-medium">{s.name}</span> <span className="text-muted">({s.reason})</span>
              </span>
              <button
                onClick={() => void call("POST", `s-${s.relatedId}`, { relatedId: s.relatedId, type: "spouse" })}
                disabled={!!busy || setupRequired}
                className="px-2.5 py-1 rounded-full bg-chip border border-btn text-[12px] font-medium hover:bg-btn disabled:opacity-50 flex items-center gap-1"
              >
                {busy === `s-${s.relatedId}` ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />} Link as spouse
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-2">
        {!adding ? (
          <button
            onClick={() => setAdding(true)}
            disabled={setupRequired}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-medium bg-chip border border-btn hover:bg-btn transition-colors disabled:opacity-50"
          >
            <UserPlus size={13} /> Link someone
          </button>
        ) : (
          <div className="rounded-xl border border-[#EBEAE7] bg-white p-2 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[12.5px] text-muted flex-shrink-0">They are {contact.name.split(" ")[0] || "this contact"}&apos;s</span>
              <div className="w-[220px]">
                <SelectBox label="Relationship" value={type} onChange={(v) => setType(v as LinkType)}>
                  {LINK_TYPES.map((t) => (
                    <option key={t.type} value={t.type}>
                      {t.label}
                    </option>
                  ))}
                </SelectBox>
              </div>
              <button onClick={() => (setAdding(false), setQ(""))} aria-label="Close" className="ml-auto text-muted hover:text-ink">
                <X size={14} />
              </button>
            </div>
            <div className="flex items-center gap-2 bg-chip rounded-full px-3 py-1.5">
              <Search size={13} className="text-muted flex-shrink-0" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search Contacts by name, email or phone"
                aria-label="Search Contacts to link"
                className="flex-1 min-w-0 bg-transparent outline-none text-[13px]"
              />
            </div>
            {words.length > 0 && (
              <div className="flex flex-col gap-1 max-h-[200px] overflow-y-auto">
                {matches.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => void call("POST", c.id, { relatedId: c.id, type })}
                    disabled={!!busy}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg hover:bg-[#F3F2F0] text-left text-[13px] disabled:opacity-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{c.name}</span>
                      <span className="block truncate text-[11.5px] text-muted">{[c.email, c.phone, c.city].filter(Boolean).join(" · ")}</span>
                    </span>
                    {busy === c.id ? <Loader2 size={13} className="animate-spin flex-shrink-0" /> : <span className="text-[12px] text-muted flex-shrink-0">Link as {LINK_LABEL[type].toLowerCase()}</span>}
                  </button>
                ))}
                {matches.length === 0 && <div className="px-3 py-1.5 text-[12.5px] text-muted">No one in Contacts matches “{q.trim()}”. Add them to Contacts first.</div>}
              </div>
            )}
          </div>
        )}
      </div>
      {error && <div className="mt-2 text-[12.5px] text-[#B42318]">{error}</div>}
    </div>
  );
}
