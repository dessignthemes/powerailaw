import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { listTemplateFolders, renameTemplateFolder, deleteTemplateFolder } from "@/lib/data/templateFolders";
import { folderFail } from "@/lib/templateFolderApi";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };

// PATCH { name }: rename.
export async function PATCH(request: Request, { params }: P) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as { name?: unknown };
    await renameTemplateFolder(orgId, id, b.name);
    return NextResponse.json(await listTemplateFolders(orgId));
  } catch (e) {
    return folderFail("PATCH /api/template-folders", e);
  }
}

// DELETE: the folder and its subfolders; their templates go back to "not in a folder".
export async function DELETE(_request: Request, { params }: P) {
  try {
    const { orgId } = await requireUserOrg();
    const { id } = await params;
    await deleteTemplateFolder(orgId, id);
    return NextResponse.json(await listTemplateFolders(orgId));
  } catch (e) {
    return folderFail("DELETE /api/template-folders", e);
  }
}
