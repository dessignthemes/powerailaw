"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X, UserRound } from "lucide-react";
import { newContactPerson, rolesFor, type ContactPerson } from "@/lib/clients/card";
import { Heading, Field, input } from "@/components/clientCard/cardUi";

type Found = { id: string; name: string; email: string | null; phone: string | null; mobile?: string | null; company: string };

// The Name box of a person on a company card: type a name, or pick someone
// already in Contacts (their email, phone and cell fill the empty boxes).
function PersonNameInput({ value, onChange, onPick }: { value: string; onChange: (v: string) => void; onPick: (c: Found) => void }) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ q: string; list: Found[] }>({ q: "", list: [] });
  const box = useRef<HTMLDivElement>(null);
  const q = value.trim();
  useEffect(() => {
    if (!open || q.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/contacts/search?${new URLSearchParams({ q, kind: "person" })}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d: { results?: Found[] }) => live && setFound({ q, list: d.results ?? [] }))
        .catch(() => undefined);
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const list = found.q === q && q.length >= 2 ? found.list.filter((c) => c.name.toLowerCase() !== q.toLowerCase() || found.list.length > 1) : [];
  return (
    <div ref={box} className="relative">
      <input
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        placeholder="Type a name, or pick from Contacts"
        autoComplete="off"
        spellCheck={false}
        className={input}
      />
      {open && q.length >= 2 && list.length > 0 && (
        <div className="absolute z-50 left-0 right-0 mt-1 max-h-[240px] overflow-y-auto bg-white border border-line rounded-xl shadow-lg py-1">
          <div className="px-3 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">In Contacts</div>
          {list.map((c) => (
            <button
              key={c.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[#F3F2F0] flex items-start gap-2"
            >
              <UserRound size={14} className="text-muted mt-0.5 flex-shrink-0" />
              <span className="min-w-0">
                <span className="block text-[13.5px] truncate">{c.name}</span>
                <span className="block text-[11.5px] text-muted truncate">{[c.company, c.email, c.phone || c.mobile].filter(Boolean).join(" · ") || "No details yet"}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// The people the firm deals with at the business, estate, trust or agency.
export default function ContactPeople({ entityType, people, onChange }: { entityType: string; people: ContactPerson[]; onChange: (p: ContactPerson[]) => void }) {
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
                <PersonNameInput
                  value={p.name}
                  onChange={(name) => setOne(p.id, { name })}
                  onPick={(c) =>
                    setOne(p.id, {
                      name: c.name,
                      ...(c.email && !p.email ? { email: c.email } : {}),
                      ...(c.phone && !p.phone ? { phone: c.phone } : {}),
                      ...(c.mobile && !p.cell ? { cell: c.mobile } : {}),
                    })
                  }
                />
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
