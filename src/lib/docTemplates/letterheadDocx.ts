import "server-only";
import PizZip from "pizzip";

// A Word letterhead: the firm's own .docx (its header and footer, page margins,
// styles, and anything at the top of its first page) with the generated
// document's paragraphs put in after it, so the letterhead looks exactly as in
// Word.

const BODY_OPEN = /<w:body>/;

// The body's last element is its own section settings (headers, footers, margins).
function splitBody(xml: string): { head: string; content: string; sectPr: string; tail: string } | null {
  const open = xml.search(BODY_OPEN);
  const close = xml.lastIndexOf("</w:body>");
  if (open < 0 || close < 0) return null;
  const start = open + "<w:body>".length;
  const inner = xml.slice(start, close);
  const s = inner.lastIndexOf("<w:sectPr");
  const sectPr = s >= 0 && !inner.slice(s).includes("</w:p>") ? inner.slice(s) : "";
  return { head: xml.slice(0, start), content: sectPr ? inner.slice(0, s) : inner, sectPr, tail: xml.slice(close) };
}

// Empty paragraphs at the end of the letterhead's page are dropped (the document follows straight on).
function trimTrailingEmpty(content: string): string {
  let c = content;
  for (let i = 0; i < 200; i++) {
    const at = Math.max(c.lastIndexOf("<w:p "), c.lastIndexOf("<w:p>"));
    if (at < 0) break;
    const rest = c.slice(at);
    const selfClosing = /^<w:p\b[^>]*\/>\s*$/.test(rest);
    const plain = /^<w:p\b[\s\S]*<\/w:p>\s*$/.test(rest) && !/<w:t[ >]|<w:drawing|<w:pict|<w:object|<w:tbl|<w:sectPr|<\/w:tc>/.test(rest);
    if (!selfClosing && !plain) break;
    c = c.slice(0, at);
  }
  return c;
}

// Checks a letterhead .docx can be used (throws a plain-English message if not).
export function checkLetterheadDocx(bytes: Uint8Array): void {
  let zip: PizZip;
  try {
    zip = new PizZip(bytes);
  } catch {
    throw new Error("That Word file couldn't be opened. Save it again in Word as a .docx and try again.");
  }
  const xml = zip.file("word/document.xml")?.asText();
  if (!xml || !splitBody(xml)) throw new Error("That doesn't look like a Word (.docx) document.");
}

// The generated document (ours) inside the letterhead document.
export function putInLetterhead(ours: Uint8Array, letterhead: Uint8Array): Buffer {
  const mine = splitBody(new PizZip(ours).file("word/document.xml")!.asText());
  const zip = new PizZip(letterhead);
  const lhXml = zip.file("word/document.xml")!.asText();
  const lh = splitBody(lhXml);
  if (!mine || !lh) throw new Error("letterhead");
  const xml = lh.head + trimTrailingEmpty(lh.content) + mine.content + lh.sectPr + lh.tail;
  zip.file("word/document.xml", xml);
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}
