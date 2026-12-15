import "server-only";
import { Document, Packer, Paragraph, TextRun, AlignmentType, PageBreak, UnderlineType, Header, ImageRun } from "docx";
import type { LetterheadImage } from "@/lib/letterhead";
import { putInLetterhead } from "@/lib/docTemplates/letterheadDocx";

// Turns a filled template (see format.ts for the light formatting) into a Word file.
function runs(text: string, base: { bold?: boolean } = {}): TextRun[] {
  // **bold** inside a line; underscores stay as they are (signature and date blanks).
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((p) =>
      p.startsWith("**") && p.endsWith("**")
        ? new TextRun({ text: p.slice(2, -2), bold: true, font: "Times New Roman", size: 24 })
        : new TextRun({ text: p, bold: base.bold, font: "Times New Roman", size: 24 })
    );
}

export async function templateToDocx(filled: string, letterhead: LetterheadImage | null = null): Promise<Buffer> {
  // A Word letterhead: the document goes into the firm's own file, which keeps its header, footer and layout.
  if (letterhead?.type === "docx") {
    const plain = await templateToDocx(filled, null);
    try {
      return putInLetterhead(plain, letterhead.data);
    } catch {
      return plain; // the letterhead file couldn't be used; the document still gets made
    }
  }
  const paragraphs: Paragraph[] = [];
  const lines = filled.replace(/\r\n?/g, "\n").split("\n");
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (line.trim() === "---") {
      paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
      continue;
    }
    if (!line.trim()) {
      paragraphs.push(new Paragraph({ children: [], spacing: { after: 0 } }));
      continue;
    }
    if (line.startsWith("# ")) {
      paragraphs.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: line.slice(2).trim(), bold: true, underline: { type: UnderlineType.SINGLE }, font: "Times New Roman", size: 28 })] }));
      continue;
    }
    if (line.startsWith("## ")) {
      paragraphs.push(new Paragraph({ spacing: { before: 120, after: 120 }, children: runs(line.slice(3).trim(), { bold: true }) }));
      continue;
    }
    if (line.startsWith("::")) {
      paragraphs.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: runs(line.slice(2).trim()) }));
      continue;
    }
    if (line.startsWith(">>")) {
      paragraphs.push(new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 120 }, children: runs(line.slice(2).trim()) }));
      continue;
    }
    paragraphs.push(new Paragraph({ spacing: { after: 120 }, children: runs(line) }));
  }
  // The firm's letterhead across the top (first page only, or every page), as wide
  // as the text (6.5 in = 624 px), at most 2.5 in tall.
  let headers: { first?: Header; default?: Header } | undefined;
  let titlePage = false;
  if (letterhead && letterhead.width > 0 && letterhead.height > 0) {
    let w = 624;
    let h = Math.round((w * letterhead.height) / letterhead.width);
    if (h > 240) {
      w = Math.round((w * 240) / h);
      h = 240;
    }
    const pic = new Header({
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: letterhead.type, data: letterhead.data, transformation: { width: w, height: h } })] })],
    });
    if (letterhead.pages === "all") headers = { default: pic };
    else {
      headers = { first: pic, default: new Header({ children: [new Paragraph({ children: [] })] }) };
      titlePage = true;
    }
  }
  const doc = new Document({
    styles: { default: { document: { run: { font: "Times New Roman", size: 24 } } } },
    sections: [
      {
        properties: { titlePage, page: { margin: { top: letterhead ? 720 : 1440, right: 1440, bottom: 1440, left: 1440, header: 360 } } },
        ...(headers ? { headers } : {}),
        children: paragraphs,
      },
    ],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
