"use client";

import { useParams, useRouter } from "next/navigation";
import ClientCardEditor from "@/components/clientCard/ClientCardEditor";
import ContactTypePanel from "@/components/contactCard/ContactTypePanel";

// A contact (realtor, attorney, title officer, the other side…) in the same full
// card clients have. Opened from Contacts or a name on a matter.
export default function ContactCardPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  return (
    <div className="px-10 py-10">
      <ClientCardEditor
        key={id}
        id={id}
        mode="contact"
        contactPanel={(name) => <ContactTypePanel id={id} name={name} />}
        onClose={() => router.push("/dashboard/records")}
        onSaved={() => undefined}
      />
    </div>
  );
}
