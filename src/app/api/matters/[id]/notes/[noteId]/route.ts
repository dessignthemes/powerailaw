import { NextResponse } from "next/server";
import { InvoiceError } from "@/lib/data/invoices";
import { who, fail, isId } from "@/lib/data/invoiceApi";
import { updateNote, deleteNote } from "@/lib/data/matterNotes";

export const dynamic = "force-dynamic";

// PATCH { body?, pinned? } → changes a note · DELETE → removes it.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  try {
    const { orgId, userId } = await who();
    const { id, noteId } = await params;
    if (!isId(id) || !isId(noteId)) throw new InvoiceError("That note wasn't found.", 404);
    const b = (await request.json().catch(() => ({}))) as { body?: unknown; pinned?: unknown };
    return NextResponse.json({ notes: await updateNote(orgId, userId, id, noteId, b) });
  } catch (e) {
    return fail("PATCH /api/matters/[id]/notes/[noteId]", e);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  try {
    const { orgId, userId } = await who();
    const { id, noteId } = await params;
    if (!isId(id) || !isId(noteId)) throw new InvoiceError("That note wasn't found.", 404);
    return NextResponse.json({ notes: await deleteNote(orgId, userId, id, noteId) });
  } catch (e) {
    return fail("DELETE /api/matters/[id]/notes/[noteId]", e);
  }
}
