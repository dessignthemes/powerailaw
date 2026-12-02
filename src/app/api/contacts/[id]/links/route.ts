import { NextResponse } from "next/server";
import { listLinks, addLink, removeLink } from "@/lib/data/contactLinks";
import { contactError } from "../../errors";

export const dynamic = "force-dynamic";

// GET → { links, suggestions, setupRequired }: who this contact is linked to (spouse, parent…).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json(await listLinks(id));
  } catch (error) {
    return contactError("GET /api/contacts/[id]/links", error);
  }
}

// POST { relatedId, type, note? } — link two contacts (both cards show it).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await addLink(id, (await request.json().catch(() => ({}))) as Record<string, unknown>);
    return NextResponse.json(await listLinks(id));
  } catch (error) {
    return contactError("POST /api/contacts/[id]/links", error);
  }
}

// DELETE ?related=<id> — remove the link (both ways).
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const related = new URL(request.url).searchParams.get("related") ?? "";
    if (related) await removeLink(id, related);
    return NextResponse.json(await listLinks(id));
  } catch (error) {
    return contactError("DELETE /api/contacts/[id]/links", error);
  }
}
