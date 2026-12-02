import { NextResponse } from "next/server";
import {
  requireUserOrg,
  requireMatterAccess,
  listDocuments,
  createDocumentFromUpload,
} from "@/lib/data/documents";
import { errorResponse } from "@/lib/apiErrors";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // large files (up to 100 MB) are checked here

// GET /api/documents?matterId=… (omit matterId for every matter you can see)
export async function GET(request: Request) {
  try {
    const sp = new URL(request.url).searchParams;
    const matterId = sp.get("matterId");
    const first = Number(sp.get("first")); // ?first=20: just the most recent, for a quick first view
    const { orgId } = matterId ? await requireMatterAccess(matterId) : await requireUserOrg();
    const documents = await listDocuments(orgId, matterId ?? undefined, Number.isInteger(first) && first > 0 ? Math.min(first, 200) : undefined);
    return NextResponse.json({ documents });
  } catch (error) {
    return errorResponse("GET /api/documents", error);
  }
}

// POST /api/documents { matterId, title, path, fileModifiedAt? } — finalize a new upload
export async function POST(request: Request) {
  try {
    const { matterId, title, path, fileModifiedAt, folderId } = (await request.json()) as {
      matterId: string;
      title: string;
      path: string;
      fileModifiedAt?: string | null;
      folderId?: string | null;
    };
    const ctx = await requireMatterAccess(matterId);
    const document = await createDocumentFromUpload({
      orgId: ctx.orgId,
      matterId: ctx.matter.id,
      userId: ctx.user.id,
      userEmail: ctx.user.email,
      title,
      path,
      fileModifiedAt,
      folderId: typeof folderId === "string" ? folderId : null,
    });
    return NextResponse.json({ document }, { status: 201 });
  } catch (error) {
    return errorResponse("POST /api/documents", error);
  }
}
