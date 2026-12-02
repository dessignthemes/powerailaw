import "server-only";
import { NextResponse } from "next/server";
import { AccessError } from "@/lib/data/documents";
import { LibraryError } from "@/lib/data/library";
import { errorResponse } from "@/lib/apiErrors";

export function libraryFail(where: string, error: unknown) {
  if (error instanceof LibraryError) return NextResponse.json({ error: error.message, ...(error.status === 503 ? { code: "setup_required" } : {}) }, { status: error.status });
  if (error instanceof AccessError) return NextResponse.json({ error: error.message }, { status: error.status });
  return errorResponse(where, error);
}
