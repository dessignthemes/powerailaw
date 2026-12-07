import { NextResponse } from "next/server";
import { InvoiceError } from "@/lib/data/invoices";
import { who, fail, isId } from "@/lib/data/invoiceApi";
import { listNotes, addNote } from "@/lib/data/matterNotes";

export const dynamic = "force-dynamic";

// GET → the matter's notes (pinned first, newest first) · POST { body } → adds a note.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId, userId } = await who();
    const { id } = await params;
    if (!isId(id)) throw new InvoiceError("That matter wasn't found.", 404);
    return NextResponse.json({ notes: await listNotes(orgId, userId, id) });
  } catch (e) {
    return fail("GET /api/matters/[id]/notes", e);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { orgId, userId } = await who();
    const { id } = await params;
    if (!isId(id)) throw new InvoiceError("That matter wasn't found.", 404);
    const b = (await request.json().catch(() => ({}))) as { body?: unknown };
    return NextResponse.json({ notes: await addNote(orgId, userId, id, b.body) });
  } catch (e) {
    return fail("POST /api/matters/[id]/notes", e);
  }
}
