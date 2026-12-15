import { NextResponse } from "next/server";
import { requireUserOrg, AccessError } from "@/lib/data/documents";
import { errorResponse } from "@/lib/apiErrors";
import { getLetterhead, letterheadUrl, uploadLetterhead, removeLetterhead, updateLetterhead, LetterheadError } from "@/lib/letterhead";

export const dynamic = "force-dynamic";

function fail(where: string, e: unknown) {
  if (e instanceof LetterheadError || e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: e.status });
  return errorResponse(where, e);
}
async function current(orgId: string) {
  const s = await getLetterhead(orgId);
  return { ...s, path: undefined, hasImage: !!s.path, url: await letterheadUrl(orgId, s) };
}

// GET → the letterhead settings, with a short-lived link to the picture.
export async function GET() {
  try {
    const { orgId } = await requireUserOrg();
    return NextResponse.json(await current(orgId), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return fail("GET /api/letterhead", e);
  }
}

// POST (form data "file"): a new letterhead (Word .docx, or a PNG/JPG picture).
export async function POST(request: Request) {
  try {
    const { orgId } = await requireUserOrg();
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a Word file (.docx) or a PNG or JPG picture." }, { status: 400 });
    if (/\.doc$/i.test(file.name)) return NextResponse.json({ error: "Old .doc files can't be used. In Word, use File → Save As → Word Document (.docx), then upload that." }, { status: 400 });
    await uploadLetterhead(orgId, new Uint8Array(await file.arrayBuffer()), file.name);
    return NextResponse.json(await current(orgId));
  } catch (e) {
    return fail("POST /api/letterhead", e);
  }
}

// PATCH { pages?: "first"|"all", newDocs?: boolean, template?: id, on?: boolean }
export async function PATCH(request: Request) {
  try {
    const { orgId } = await requireUserOrg();
    await updateLetterhead(orgId, (await request.json().catch(() => ({}))) as Record<string, unknown>);
    return NextResponse.json(await current(orgId));
  } catch (e) {
    return fail("PATCH /api/letterhead", e);
  }
}

// DELETE: remove the picture (the ticked templates are remembered).
export async function DELETE() {
  try {
    const { orgId } = await requireUserOrg();
    await removeLetterhead(orgId);
    return NextResponse.json(await current(orgId));
  } catch (e) {
    return fail("DELETE /api/letterhead", e);
  }
}
