import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { createAdminClient } from "@/lib/supabase/admin";
import { listMatterContacts } from "@/lib/data/matterContacts";
import { cleanDetails, partyPrefix, MAX_PARTIES } from "@/lib/matters/details";

export const dynamic = "force-dynamic";

export type Party = { name: string; role: string; phone?: string };

// GET → everyone and every company on the matter, to pick as a check's payee or
// a deposit's payer: the client, buyers and sellers, realtors and brokerages,
// attorneys and their firms, the lender, title company, settlement agent, the
// deposit holder, and linked contacts (with their company). Email not needed.
export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ parties: [] });
    const db = createAdminClient();
    const { data: m } = await db.from("matters").select("*").eq("id", id).eq("org_id", orgId).maybeSingle();
    const row = m as { client_id?: string | null; details?: unknown } | null;
    if (!row) return NextResponse.json({ parties: [] });

    const parties: Party[] = [];
    const seen = new Set<string>();
    // phone: the number we know for them (for call backs), when there is one.
    const add = (name: string | null | undefined, role: string, phone?: string | null) => {
      const n = (name ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
      const k = n.toLowerCase();
      const ph = (phone ?? "").trim().slice(0, 60);
      if (n.length < 2) return;
      if (seen.has(k)) {
        const had = parties.find((x) => x.name.toLowerCase() === k);
        if (had && !had.phone && ph) had.phone = ph;
        return;
      }
      seen.add(k);
      parties.push({ name: n, role, ...(ph ? { phone: ph } : {}) });
    };
    // A box that may hold several names ("John Smith, Mary Smith"); one phone goes with a single name.
    const addNames = (v: string | null | undefined, role: string, phone?: string | null) => {
      const names = (v ?? "").split(/\s*(?:,|;|\band\b|&)\s*/i).filter((x) => x.trim());
      for (const n of names) add(n, role, names.length === 1 ? phone : null);
    };

    if (row.client_id) {
      const { data: c } = await db.from("clients").select("name, phone").eq("id", row.client_id).eq("org_id", orgId).maybeSingle();
      add((c as { name?: string } | null)?.name, "Client", (c as { phone?: string | null } | null)?.phone);
    }
    const d = cleanDetails(row.details);
    const v = (k: string) => d[k]?.value ?? "";
    addNames(v("clientNames"), "Client", v("clientPhone"));
    for (const side of ["buyer", "seller"] as const) {
      const role = side === "buyer" ? "Buyer" : "Seller";
      addNames(v(`${side}Names`), role, v(`${side}Phone`));
      for (let i = 2; i <= MAX_PARTIES; i++) addNames(v(`${partyPrefix(side, i)}Names`), role, v(`${partyPrefix(side, i)}Phone`));
    }
    addNames(v("otherNames"), "Other party");
    // Companies first, then the person there.
    const pairs: [string, string, string][] = [
      ["buyerAttorney", "Buyer's attorney's firm", "Buyer's attorney"],
      ["sellerAttorney", "Seller's attorney's firm", "Seller's attorney"],
      ["otherAttorney", "Other side's attorney's firm", "Other side's attorney"],
      ["buyerAgent", "Buyer's brokerage", "Buyer's realtor"],
      ["listingAgent", "Listing brokerage", "Listing agent"],
      ["referral", "Referral company", "Referred by"],
    ];
    for (const [p, firmRole, personRole] of pairs) {
      add(v(`${p}Firm`), firmRole);
      add(v(`${p}Name`), personRole, v(`${p}Phone`));
    }
    const singles: [string, string][] = [
      ["depositPayableTo", "Deposit payable to"],
      ["escrowHolder", "Deposit held by"],
      ["lender", "Lender"],
      ["loanOfficerName", "Loan officer"],
      ["titleCompany", "Title company"],
      ["titleContactName", "Title officer"],
      ["settlementAgent", "Settlement agent"],
      ["inspector", "Inspector"],
      ["surveyor", "Surveyor"],
    ];
    for (const [k, role] of singles) add(v(k), role);
    add(v("loanOfficerName"), "Loan officer", v("loanOfficerPhone"));
    add(v("titleContactName"), "Title officer", v("titleContactPhone"));
    // Contacts linked to the matter (and the company they work for).
    for (const c of await listMatterContacts(orgId, id).catch(() => [])) {
      add(c.name, c.role || (c.kind === "client" ? "Client" : "Contact"), c.phone);
      if (c.company) add(c.company, c.role ? `${c.role}'s company` : "Company");
    }
    return NextResponse.json({ parties }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("GET /api/matters/[id]/parties failed:", e);
    return NextResponse.json({ parties: [] });
  }
}
