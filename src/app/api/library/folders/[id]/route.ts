import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { listLibrary, renameFolder, deleteFolder } from "@/lib/data/library";
import { libraryFail } from "@/lib/library/api";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };
const validId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

// PATCH { name } renames a library folder.
export async function PATCH(request: Request, { params }: P) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: "Folder not found." }, { status: 404 });
    const b = (await request.json().catch(() => ({}))) as { name?: unknown };
    await renameFolder(orgId, id, b.name);
    return NextResponse.json(await listLibrary(orgId));
  } catch (e) {
    return libraryFail("PATCH /api/library/folders/[id]", e);
  }
}

// DELETE removes the folder; its documents stay (not in a folder).
export async function DELETE(_r: Request, { params }: P) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: "Folder not found." }, { status: 404 });
    await deleteFolder(orgId, id);
    return NextResponse.json(await listLibrary(orgId));
  } catch (e) {
    return libraryFail("DELETE /api/library/folders/[id]", e);
  }
}
