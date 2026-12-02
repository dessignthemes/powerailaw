import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { listLibrary, updateLibraryItem, deleteLibraryFile, libraryFileUrl, copyToMatter } from "@/lib/data/library";
import { libraryFail } from "@/lib/library/api";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ kind: string; id: string }> };

// GET (files) → { url } to open it; ?download=1 saves it under its name.
export async function GET(request: Request, { params }: P) {
  try {
    const { orgId } = await requireUserOrg();
    const { kind, id } = await params;
    if (kind !== "file") return NextResponse.json({ error: "Not found." }, { status: 404 });
    const download = new URL(request.url).searchParams.get("download") === "1";
    return NextResponse.json({ url: await libraryFileUrl(orgId, id, download) });
  } catch (e) {
    return libraryFail("GET /api/library/items", e);
  }
}

// PATCH { name?, folderId?, matterTypes?, description? }: move, tag or rename.
export async function PATCH(request: Request, { params }: P) {
  try {
    const { orgId } = await requireUserOrg();
    const { kind, id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    await updateLibraryItem(orgId, kind, id, b);
    return NextResponse.json(await listLibrary(orgId));
  } catch (e) {
    return libraryFail("PATCH /api/library/items", e);
  }
}

// POST { action: "copy", matterId } (files): a copy goes into that matter's Documents.
export async function POST(request: Request, { params }: P) {
  try {
    const { orgId, user } = await requireUserOrg();
    const { kind, id } = await params;
    const b = (await request.json().catch(() => ({}))) as { action?: unknown; matterId?: unknown };
    if (kind !== "file" || b.action !== "copy") return NextResponse.json({ error: "Nothing to do." }, { status: 400 });
    return NextResponse.json({ document: await copyToMatter(orgId, { id: user.id, email: user.email ?? null }, id, b.matterId) });
  } catch (e) {
    return libraryFail("POST /api/library/items", e);
  }
}

// DELETE (files) removes it from the library. Copies already on matters stay.
export async function DELETE(_r: Request, { params }: P) {
  try {
    const { orgId } = await requireUserOrg();
    const { kind, id } = await params;
    if (kind !== "file") return NextResponse.json({ error: "Fill-in templates are deleted in AI Templates." }, { status: 400 });
    await deleteLibraryFile(orgId, id);
    return NextResponse.json(await listLibrary(orgId));
  } catch (e) {
    return libraryFail("DELETE /api/library/items", e);
  }
}
