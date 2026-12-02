import { NextResponse } from "next/server";
import { requireUserOrg } from "@/lib/data/documents";
import { listLibrary, createFolder, addLibraryFile, libraryUploadUrl } from "@/lib/data/library";
import { libraryFail } from "@/lib/library/api";

export const dynamic = "force-dynamic";

// GET → { folders, items }: the firm's library (uploaded files and fill-in templates).
export async function GET() {
  try {
    const { orgId } = await requireUserOrg();
    return NextResponse.json(await listLibrary(orgId), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return libraryFail("GET /api/library", e);
  }
}

// POST { action: "folder", name } | { action: "upload-url", fileName, size } | { action: "file", path, name, folderId, matterTypes }
export async function POST(request: Request) {
  try {
    const { orgId, user } = await requireUserOrg();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "upload-url") return NextResponse.json(await libraryUploadUrl(orgId, b.fileName, b.size));
    if (b.action === "folder") await createFolder(orgId, b.name);
    else if (b.action === "file") await addLibraryFile(orgId, user.id, b);
    else return NextResponse.json({ error: "Nothing to do." }, { status: 400 });
    return NextResponse.json(await listLibrary(orgId));
  } catch (e) {
    return libraryFail("POST /api/library", e);
  }
}
