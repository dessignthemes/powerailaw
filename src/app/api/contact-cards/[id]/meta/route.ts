import { NextResponse } from "next/server";
import { saveContactMeta } from "@/lib/contacts/contactCard";
import { contactError } from "@/app/api/contacts/errors";

export const dynamic = "force-dynamic";

// PATCH { category?, vendorType?, role?, employerId? } → { contact }
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json({ contact: await saveContactMeta(id, await request.json()) });
  } catch (error) {
    return contactError("PATCH /api/contact-cards/[id]/meta", error);
  }
}
