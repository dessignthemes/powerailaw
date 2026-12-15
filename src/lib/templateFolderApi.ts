import "server-only";
import { NextResponse } from "next/server";
import { AccessError } from "@/lib/data/documents";
import { errorResponse } from "@/lib/apiErrors";
import { TemplateFolderError } from "@/lib/data/templateFolders";

export function folderFail(where: string, e: unknown) {
  if (e instanceof TemplateFolderError) return NextResponse.json({ error: e.message, ...(e.status === 503 ? { code: "setup_required" } : {}) }, { status: e.status });
  if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: e.status });
  return errorResponse(where, e);
}

