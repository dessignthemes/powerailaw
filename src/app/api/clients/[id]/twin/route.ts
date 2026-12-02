import { NextResponse } from "next/server";
import { requireUserOrg, AccessError } from "@/lib/data/documents";
import { createAdminClient } from "@/lib/supabase/admin";
import { twinContact } from "@/lib/contacts/detailsSync";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };
const validId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

// A client card's place in Contacts, used to link it to related people (spouse, partner…).
// GET → { contactId } (null when there's none yet); POST makes it.
async function handle(id: string, create: boolean) {
  const { orgId, user } = await requireUserOrg();
  if (!validId(id)) return NextResponse.json({ error: "Client not found." }, { status: 404 });
  const { data } = await createAdminClient().from("clients").select("id").eq("id", id).eq("org_id", orgId).maybeSingle();
  if (!data) return NextResponse.json({ error: "Client not found." }, { status: 404 });
  const contactId = await twinContact(orgId, user.id, id, create);
  if (create && !contactId) return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  return NextResponse.json({ contactId });
}

function fail(where: string, error: unknown) {
  if (error instanceof AccessError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(`${where} failed:`, error);
  return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
}

export async function GET(_r: Request, { params }: P) {
  try {
    return await handle((await params).id, false);
  } catch (error) {
    return fail("GET /api/clients/[id]/twin", error);
  }
}

export async function POST(_r: Request, { params }: P) {
  try {
    return await handle((await params).id, true);
  } catch (error) {
    return fail("POST /api/clients/[id]/twin", error);
  }
}
