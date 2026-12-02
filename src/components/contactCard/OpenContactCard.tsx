"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { Contact } from "@/lib/records/contactTypes";

// Opening a contact (from Contacts, or a name clicked on a matter): clients go to
// their full client card, everyone else to the same full card as a contact.
export default function OpenContactCard({ contact, onClientCard }: { contact: Contact; onClientCard: (c: Contact) => void }) {
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (contact.category === "client" && (contact.kind === "person" || contact.kind === "company")) onClientCard(contact);
    else router.push(`/dashboard/records/${contact.id}`);
  }, [contact, onClientCard, router]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/10">
      <div className="bg-white rounded-2xl px-5 py-3 text-[13.5px] flex items-center gap-2">
        <Loader2 size={14} className="animate-spin" /> Opening {contact.name}…
      </div>
    </div>
  );
}
