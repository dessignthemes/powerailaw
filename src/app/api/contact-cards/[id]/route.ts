import { NextResponse } from "next/server";
import { getContactCard, saveContactCard, ContactCardSetupError } from "@/lib/contacts/contactCard";
import { contactError } from "@/app/api/contacts/errors";

export const dynamic = "force-dynamic";

// GET → { card: { id, cardType, profile }, contact }: a contact as a full card.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json({ ...(await getContactCard(id)), templates: false });
  } catch (error) {
    return contactError("GET /api/contact-cards/[id]", error);
  }
}

// PUT { cardType, profile } → { card }
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json({ card: await saveContactCard(id, await request.json()) });
  } catch (error) {
    if (error instanceof ContactCardSetupError) return NextResponse.json({ error: error.message, code: "setup_required" }, { status: 503 });
    return contactError("PUT /api/contact-cards/[id]", error);
  }
}
