import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { listTemplateFolders, createTemplateFolders, placeTemplate } from "@/lib/data/templateFolders";
import { folderFail } from "@/lib/templateFolderApi";

export const dynamic = "force-dynamic";

// GET → { folders, placed: { doc: {templateId: folderId}, workflow: {...} } }
export async function GET() {
  try {
    const { orgId } = await requireUserOrg();
    return NextResponse.json(await listTemplateFolders(orgId), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return folderFail("GET /api/template-folders", e);
  }
}

// POST { action: "create", names: string | string[], parentId? } | { action: "place", kind: "doc"|"workflow", id, folderId|null }
export async function POST(request: Request) {
  try {
    const { orgId } = await requireUserOrg();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "create") await createTemplateFolders(orgId, b.names, b.parentId);
    else if (b.action === "place") await placeTemplate(orgId, b.kind, b.id, b.folderId);
    else return NextResponse.json({ error: "Nothing to do." }, { status: 400 });
    return NextResponse.json(await listTemplateFolders(orgId));
  } catch (e) {
    return folderFail("POST /api/template-folders", e);
  }
}
