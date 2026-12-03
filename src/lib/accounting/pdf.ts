import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

// Simple, clean letter-size PDFs for invoices and statements (pdf-lib, the
// standard Helvetica font, so nothing to download or install).

const W = 612;
const H = 792;
const M = 54; // margin
const GREY = rgb(0.42, 0.42, 0.42);
const LINE = rgb(0.86, 0.85, 0.83);
const INK = rgb(0.1, 0.1, 0.1);

// Helvetica (WinAnsi) can't draw every character: swap the common ones, drop the rest.
const clean = (s: string) =>
  String(s ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/·/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E -ÿ]/g, "");

export type Col = { label: string; width: number; align?: "left" | "right" };

export class Pdf {
  doc!: PDFDocument;
  page!: PDFPage;
  font!: PDFFont;
  bold!: PDFFont;
  y = H - M;
  private footer = "";

  static async create(footer = "") {
    const p = new Pdf();
    p.doc = await PDFDocument.create();
    p.font = await p.doc.embedFont(StandardFonts.Helvetica);
    p.bold = await p.doc.embedFont(StandardFonts.HelveticaBold);
    p.footer = clean(footer);
    p.addPage();
    return p;
  }

  addPage() {
    this.page = this.doc.addPage([W, H]);
    this.y = H - M;
    if (this.footer) this.page.drawText(this.footer, { x: M, y: 30, size: 8, font: this.font, color: GREY });
  }

  ensure(space: number) {
    if (this.y - space < M + 20) this.addPage();
  }

  text(s: string, opts: { x?: number; size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; right?: number } = {}) {
    const size = opts.size ?? 10;
    const f = opts.bold ? this.bold : this.font;
    const t = clean(s);
    const x = opts.right !== undefined ? opts.right - f.widthOfTextAtSize(t, size) : opts.x ?? M;
    this.page.drawText(t, { x, y: this.y, size, font: f, color: opts.color ?? INK });
  }

  // Wrapped paragraph; moves down.
  para(s: string, opts: { size?: number; width?: number; x?: number; color?: ReturnType<typeof rgb>; bold?: boolean } = {}) {
    const size = opts.size ?? 10;
    const f = opts.bold ? this.bold : this.font;
    for (const raw of clean(s).split("\n")) {
      const words = raw.split(/\s+/);
      let line = "";
      for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(next, size) > (opts.width ?? W - 2 * M) && line) {
          this.ensure(size + 4);
          this.page.drawText(line, { x: opts.x ?? M, y: this.y, size, font: f, color: opts.color ?? INK });
          this.y -= size + 4;
          line = w;
        } else line = next;
      }
      this.ensure(size + 4);
      this.page.drawText(line, { x: opts.x ?? M, y: this.y, size, font: f, color: opts.color ?? INK });
      this.y -= size + 4;
    }
  }

  gap(n = 10) {
    this.y -= n;
  }

  rule() {
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.7, color: LINE });
  }

  // Header: firm name left, document title right.
  header(firm: string, title: string, sub: string[]) {
    this.text(firm || "Statement", { size: 15, bold: true });
    this.text(title, { size: 15, bold: true, right: W - M });
    this.y -= 18;
    for (const s of sub) {
      this.text(s, { size: 9, color: GREY, right: W - M });
      this.y -= 12;
    }
    this.gap(8);
  }

  // Two blocks side by side (e.g. Bill to / Matter).
  blocks(left: { title: string; lines: string[] }, right: { title: string; lines: string[] }) {
    const top = this.y;
    const draw = (b: { title: string; lines: string[] }, x: number) => {
      this.y = top;
      this.text(b.title.toUpperCase(), { x, size: 8, bold: true, color: GREY });
      this.y -= 13;
      for (const l of b.lines.filter(Boolean)) {
        this.text(l, { x, size: 10 });
        this.y -= 13;
      }
      return this.y;
    };
    const a = draw(left, M);
    const b = draw(right, W / 2 + 10);
    this.y = Math.min(a, b) - 8;
  }

  table(cols: Col[], rows: (string | number)[][], opts: { totals?: [string, string][] } = {}) {
    const xs: number[] = [];
    let x = M;
    for (const c of cols) {
      xs.push(x);
      x += c.width;
    }
    const head = () => {
      this.ensure(30);
      this.page.drawRectangle({ x: M, y: this.y - 5, width: W - 2 * M, height: 18, color: rgb(0.953, 0.949, 0.941) });
      cols.forEach((c, i) => this.text(c.label, { x: c.align === "right" ? undefined : xs[i] + 4, right: c.align === "right" ? xs[i] + c.width - 4 : undefined, size: 8.5, bold: true, color: GREY }));
      this.y -= 20;
    };
    head();
    for (const r of rows) {
      // Wrap the widest (description) column; others single line.
      const lines = r.map((v, i) => {
        const s = clean(String(v ?? ""));
        if (cols[i].align === "right") return [s];
        const out: string[] = [];
        let line = "";
        for (const w of s.split(/\s+/)) {
          const next = line ? `${line} ${w}` : w;
          if (this.font.widthOfTextAtSize(next, 9.5) > cols[i].width - 8 && line) {
            out.push(line);
            line = w;
          } else line = next;
        }
        out.push(line);
        return out.slice(0, 6);
      });
      const h = Math.max(...lines.map((l) => l.length)) * 12 + 4;
      if (this.y - h < M + 20) {
        this.addPage();
        head();
      }
      const top = this.y;
      lines.forEach((ls, i) =>
        ls.forEach((l, j) => {
          this.y = top - j * 12;
          this.text(l, { x: cols[i].align === "right" ? undefined : xs[i] + 4, right: cols[i].align === "right" ? xs[i] + cols[i].width - 4 : undefined, size: 9.5 });
        })
      );
      this.y = top - h + 4;
      this.rule();
      this.y -= 12;
    }
    if (opts.totals?.length) {
      this.gap(2);
      for (const [l, v] of opts.totals) {
        this.ensure(16);
        const last = l === opts.totals[opts.totals.length - 1][0];
        this.text(l, { right: W - M - 110, size: last ? 11 : 10, bold: last });
        this.text(v, { right: W - M - 4, size: last ? 11 : 10, bold: last });
        this.y -= 16;
      }
    }
  }

  async bytes() {
    return new Uint8Array(await this.doc.save());
  }
}

export const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const day = (iso: string | null) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
