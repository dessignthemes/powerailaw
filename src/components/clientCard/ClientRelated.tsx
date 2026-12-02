"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, UserPlus } from "lucide-react";
import ContactRelationships from "@/components/records/ContactRelationships";
import type { Contact } from "@/lib/records/contactTypes";

// "Related people" on a client card (spouse, partner, co-buyer's relationship…).
// The links are kept on the client's place in Contacts, so both cards show them.
export default function ClientRelated({ clientId, name, isPerson }: { clientId: string; name: string; isPerson: boolean }) {
  const router = useRouter();
  const [contactId, setContactId] = useState<string | null | undefined>(undefined);
  const [all, setAll] = useState<Contact[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/clients/${clientId}/twin`)
      .then((r) => (r.ok ? r.json() : { contactId: null }))
      .then((d) => live && setContactId(d.contactId ?? null))
      .catch(() => live && setContactId(null));
    fetch("/api/contacts")
      .then((r) => (r.ok ? r.json() : { contacts: [] }))
      .then((d) => live && setAll((d.contacts ?? []) as Contact[]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [clientId]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/clients/${clientId}/twin`, { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.contactId) throw new Error(d.error ?? "That didn't work. Please try again.");
      setContactId(d.contactId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h3 className="text-[16px] font-semibold mb-1">Related people</h3>
      <p className="text-[12.5px] text-muted mb-4">Spouse, partner, family or business partner. Linked both ways, so the other card shows it too.</p>
      {contactId === undefined ? (
        <div className="text-[13px] text-muted flex items-center gap-2">
          <Loader2 size={13} className="animate-spin" /> Loading…
        </div>
      ) : contactId ? (
        <ContactRelationships
          contact={{ id: contactId, kind: isPerson ? "person" : "company", name } as Contact}
          allContacts={all}
          onOpenContact={(c) => router.push(`/dashboard/records/${c.id}`)}
        />
      ) : (
        <>
          <button onClick={() => void start()} disabled={busy} className="flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-3 py-1.5 rounded-full text-[13px] font-medium transition-colors">
            {busy ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} strokeWidth={1.75} />} Add a related person
          </button>
          {error && <div className="mt-2 text-[12.5px] text-[#B4232C]">{error}</div>}
        </>
      )}
    </div>
  );
}
