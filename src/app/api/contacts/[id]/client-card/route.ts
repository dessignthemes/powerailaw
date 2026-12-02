import { NextResponse } from "next/server";
import { clientCardForContact } from "@/lib/contacts/toClientCard";
import { contactError } from "../../errors";

export const dynamic = "force-dynamic";

// POST → { clientId, made }: the full client card for a client kept as a contact card.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json(await clientCardForContact(id));
  } catch (error) {
    return contactError("POST /api/contacts/[id]/client-card", error);
  }
}
