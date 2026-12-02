"use client";

import { createClient } from "@/lib/supabase/client";
import { FILE_TYPES, MAX_DOCUMENT_BYTES, fileProblemMessages, fileTypeFromName } from "@/lib/documents/fileTypes";
import type { LibraryFolder, LibraryItem } from "@/lib/library/types";

const BUCKET = "matter-documents";
type Library = { folders: LibraryFolder[]; items: LibraryItem[] };

export async function libraryJson(res: Response) {
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d?.error ?? "Something went wrong. Please try again.");
  return d;
}

// One file into the firm library: uploaded straight to storage, then checked and saved by the server.
export async function uploadToLibrary(file: File, opts: { folderId: string | null; matterTypes: string[] }): Promise<Library> {
  const type = fileTypeFromName(file.name);
  if (!type) throw new Error(`${file.name}: ${fileProblemMessages.unsupported}`);
  if (!file.size) throw new Error(`${file.name}: ${fileProblemMessages.empty}`);
  if (file.size > MAX_DOCUMENT_BYTES) throw new Error(`${file.name}: ${fileProblemMessages.too_large}`);
  const post = (body: Record<string, unknown>) => fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(libraryJson);
  const { path, token } = await post({ action: "upload-url", fileName: file.name, size: file.size });
  const { error } = await createClient().storage.from(BUCKET).uploadToSignedUrl(path, token, file, { contentType: FILE_TYPES[type].mime });
  if (error) throw new Error(`${file.name}: the upload didn't finish. Check your connection and try again.`);
  return post({ action: "file", path, name: file.name, folderId: opts.folderId, matterTypes: opts.matterTypes });
}
