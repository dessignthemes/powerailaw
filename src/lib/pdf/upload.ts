"use client";

import { PDFDocument, EncryptedPDFError } from "pdf-lib";
import { createClient } from "@/lib/supabase/client";
import { openPdf, openProblemMessages } from "@/lib/pdf/pdfjsClient";
import { hasPdfHeader, looksEncrypted, PASSWORD_PDF_MESSAGE } from "@/lib/pdf/sniff";
import { FILE_TYPES, checkFileBytes, fileProblemMessages, fileTypeFromName, MAX_DOCUMENT_BYTES } from "@/lib/documents/fileTypes";

export const MAX_PDF_BYTES = 100 * 1024 * 1024;
const BUCKET = "matter-documents";

export class UploadError extends Error {}

async function readJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new UploadError(data?.error ?? `Request failed (${res.status})`);
  return data;
}

// Quick checks in the browser so people get a clear message before
// anything is uploaded. The server re-validates every file regardless.
export async function precheckPdf(file: File | Blob, name?: string): Promise<Uint8Array> {
  if (name && !/\.pdf$/i.test(name)) throw new UploadError("This file isn't a PDF. Please upload a .pdf file.");
  if (file.size === 0) throw new UploadError("That file is empty.");
  if (file.size > MAX_PDF_BYTES) throw new UploadError("PDFs must be 100 MB or smaller.");

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfHeader(bytes)) throw new UploadError("This file isn't a PDF. Please upload a .pdf file.");
  const locked = looksEncrypted(bytes);

  const opened = await openPdf(bytes);
  if ("problem" in opened) throw new UploadError(opened.problem === "encrypted" ? PASSWORD_PDF_MESSAGE : openProblemMessages[opened.problem]);
  await opened.close();
  // Opens without a password but has editing restrictions (e.g. DocuSign): keep it as-is, view only.
  if (locked) return bytes;

  try {
    await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    if (err instanceof EncryptedPDFError) return bytes; // restricted but readable (checked above)
    throw new UploadError(openProblemMessages.damaged);
  }
  return bytes;
}

async function uploadBytes(
  bytes: Uint8Array,
  target: { matterId?: string; documentId?: string },
  fileName: string,
  contentType = "application/pdf"
) {
  const { path, token } = await fetch("/api/documents/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...target, fileName, size: bytes.byteLength }),
  }).then(readJson);

  const supabase = createClient();
  const blob = new Blob([bytes as BlobPart], { type: contentType });
  const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(path, token, blob, { contentType });
  if (error) throw new UploadError("The upload didn't finish. Check your connection and try again.");
  return path as string;
}

// The file's "Date modified" from the computer it was picked on (browsers don't
// share the created date). Files made inside the app get "now", which is right.
const fileDate = (file: File) => (file.lastModified > 0 ? new Date(file.lastModified).toISOString() : null);

export async function uploadNewDocument(matterId: string, file: File) {
  const bytes = await precheckPdf(file, file.name);
  const path = await uploadBytes(bytes, { matterId }, file.name);
  const { document } = await fetch("/api/documents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ matterId, title: file.name, path, fileModifiedAt: fileDate(file) }),
  }).then(readJson);
  return document;
}

// fileModifiedAt: only when the content is the same file (e.g. Word converted to PDF).
export async function uploadNewVersion(documentId: string, bytes: Uint8Array, basedOnVersionId: string, note: string, fileModifiedAt?: string | null) {
  const path = await uploadBytes(bytes, { documentId }, "edited.pdf");
  const { document } = await fetch(`/api/documents/${documentId}/versions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, basedOnVersionId, note, fileModifiedAt: fileModifiedAt ?? null }),
  }).then(readJson);
  return document;
}

export async function fetchVersionBytes(versionId: string): Promise<Uint8Array> {
  const { url } = await fetch(`/api/documents/versions/${versionId}`).then(readJson);
  const res = await fetch(url);
  if (!res.ok) throw new UploadError("Couldn't download this PDF. Please try again.");
  return new Uint8Array(await res.arrayBuffer());
}

export async function versionDownloadUrl(versionId: string, asDownload = false): Promise<string> {
  const { url } = await fetch(`/api/documents/versions/${versionId}${asDownload ? "?download=1" : ""}`).then(readJson);
  return url;
}

// ── Any file type (Documents section) ─────────────────────────────────────

async function precheckAny(file: File) {
  const type = fileTypeFromName(file.name);
  if (!type) throw new UploadError(fileProblemMessages.unsupported);
  if (type === "pdf") return { type, bytes: await precheckPdf(file, file.name) };
  if (file.size === 0) throw new UploadError(fileProblemMessages.empty);
  if (file.size > MAX_DOCUMENT_BYTES) throw new UploadError(fileProblemMessages.too_large);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkFileBytes(type, bytes);
  if (!check.ok) throw new UploadError(fileProblemMessages[check.problem]);
  return { type, bytes };
}

export async function uploadAnyDocument(matterId: string, file: File, folderId?: string | null) {
  const { type, bytes } = await precheckAny(file);
  const path = await uploadBytes(bytes, { matterId }, file.name, FILE_TYPES[type].mime);
  const { document } = await fetch("/api/documents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ matterId, title: file.name, path, fileModifiedAt: fileDate(file), folderId: folderId ?? null }),
  }).then(readJson);
  return document;
}

// A replacement file becomes the next version; earlier versions are kept.
export async function uploadFileAsVersion(documentId: string, file: File, basedOnVersionId: string | null) {
  const { type, bytes } = await precheckAny(file);
  const path = await uploadBytes(bytes, { documentId }, file.name, FILE_TYPES[type].mime);
  const { document } = await fetch(`/api/documents/${documentId}/versions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, basedOnVersionId, note: `Uploaded ${file.name}`, fileModifiedAt: fileDate(file) }),
  }).then(readJson);
  return document;
}

// The document's own font and text size (from its styles): serif fonts (Times New
// Roman…) are shown with Tinos, which has Times New Roman's letter widths;
// others with Liberation Sans (Arial's widths).
async function wordLook(bytes: Uint8Array): Promise<{ serif: boolean; size?: number }> {
  try {
    const { unzipSync, strFromU8 } = await import("fflate");
    const files = unzipSync(bytes, { filter: (f) => f.name === "word/styles.xml" || f.name === "word/document.xml" });
    const styles = files["word/styles.xml"] ? strFromU8(files["word/styles.xml"]) : "";
    const body = files["word/document.xml"] ? strFromU8(files["word/document.xml"]).slice(0, 200_000) : "";
    const defaults = styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] ?? "";
    const normal = styles.match(/<w:style [^>]*w:styleId="Normal"[\s\S]*?<\/w:style>/)?.[0] ?? "";
    const fontOf = (x: string) => x.match(/<w:rFonts [^>]*w:ascii="([^"]+)"/)?.[1] ?? "";
    const sizeOf = (x: string) => Number(x.match(/<w:sz w:val="(\d+)"/)?.[1] ?? 0) / 2;
    // The font most of the text uses, else the Normal style's, else the default.
    const counts = new Map<string, number>();
    for (const m of body.matchAll(/<w:rFonts [^>]*w:ascii="([^"]+)"/g)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
    const used = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    const font = used || fontOf(normal) || fontOf(defaults);
    const sizes = new Map<number, number>();
    for (const m of body.matchAll(/<w:sz w:val="(\d+)"/g)) sizes.set(Number(m[1]) / 2, (sizes.get(Number(m[1]) / 2) ?? 0) + 1);
    const size = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || sizeOf(normal) || sizeOf(defaults) || undefined;
    return { serif: /times|serif|georgia|garamond|cambria|book antiqua|palatino|century schoolbook|tinos/i.test(font) && !/sans/i.test(font), size };
  } catch {
    return { serif: false };
  }
}

const TINOS = "https://cdn.jsdelivr.net/npm/@expo-google-fonts/tinos@0.4.2";
const TINOS_FILES: Record<string, string> = {
  Regular: "400Regular/Tinos_400Regular.ttf",
  Bold: "700Bold/Tinos_700Bold.ttf",
  Italic: "400Regular_Italic/Tinos_400Regular_Italic.ttf",
  BoldItalic: "700Bold_Italic/Tinos_700Bold_Italic.ttf",
};

async function loadFonts(bytes?: Uint8Array) {
  const look = bytes ? await wordLook(bytes) : { serif: false };
  const sans = async (n: string) => {
    const res = await fetch(`/pdfjs/standard_fonts/LiberationSans-${n}.ttf`);
    if (!res.ok) throw new UploadError("Couldn't load the fonts needed to convert. Please try again.");
    return res.arrayBuffer();
  };
  // A serif font, falling back to Liberation Sans if it can't be loaded.
  const get = async (n: string) => {
    if (look.serif) {
      try {
        const res = await fetch(`${TINOS}/${TINOS_FILES[n]}`);
        if (res.ok) return await res.arrayBuffer();
      } catch {
        /* fall back below */
      }
    }
    return sans(n);
  };
  const [regular, bold, italic, boldItalic] = await Promise.all([get("Regular"), get("Bold"), get("Italic"), get("BoldItalic")]);
  return { regular, bold, italic, boldItalic, bodySize: look.size };
}

// Draws a Word (.docx) version as PDF pages in the browser, only to look at it.
// Nothing is saved and no new version is made.
// A Word (.docx) file's bytes (e.g. an email attachment) drawn as PDF pages, only to look at.
export async function wordBytesToPdf(bytes: Uint8Array, title: string): Promise<Uint8Array> {
  const { docxToPdf } = await import("@/lib/pdf/docxToPdf");
  const fonts = await loadFonts(bytes);
  try {
    return (await docxToPdf(bytes.slice().buffer, fonts, title)).pdf;
  } catch {
    throw new UploadError("This Word file couldn't be shown here. Use Download to open it in Word.");
  }
}

export async function previewWordVersion(versionId: string, title: string): Promise<Uint8Array> {
  const { docxToPdf } = await import("@/lib/pdf/docxToPdf");
  const bytes = await fetchVersionBytes(versionId);
  const fonts = await loadFonts(bytes);
  try {
    return (await docxToPdf(bytes.slice().buffer, fonts, title)).pdf;
  } catch {
    throw new UploadError("This Word file couldn't be shown here. Use Download to open it in Word.");
  }
}

// Converts a Word (.docx) version to PDF in the browser and saves the PDF as
// the document's next version. The Word version stays in the history.
export async function convertWordVersionToPdf(documentId: string, title: string, version: { id: string; versionNumber: number; fileModifiedAt?: string | null }) {
  const { docxToPdf, ConvertError } = await import("@/lib/pdf/docxToPdf");
  const bytes = await fetchVersionBytes(version.id);
  const fonts = await loadFonts(bytes);
  let pdf: Uint8Array;
  let skippedImages = 0;
  try {
    const res = await docxToPdf(bytes.slice().buffer, fonts, title);
    pdf = res.pdf;
    skippedImages = res.skippedImages;
  } catch (e) {
    if (e instanceof ConvertError) throw new UploadError(e.message);
    throw new UploadError("This Word file couldn't be converted. Open it in Word, use Save as PDF and upload that PDF instead.");
  }
  if (pdf.byteLength > MAX_PDF_BYTES) throw new UploadError("The converted PDF is larger than 100 MB, so it can't be saved.");
  const document = await uploadNewVersion(documentId, pdf, version.id, `Converted to PDF from version ${version.versionNumber} (Word)`, version.fileModifiedAt);
  return { document, skippedImages };
}
