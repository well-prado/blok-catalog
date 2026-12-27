// pdf/create@1: a simple PDF from a list of blocks (title, paragraph, table, image, pageBreak), laid out top to bottom
// with pdf-lib and the standard Helvetica fonts. Pure: no connection, no effect, no module-level state.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

type Block =
  | { type: "title"; text: string; size?: number }
  | { type: "paragraph"; text: string; size?: number; bold?: boolean; align?: "left" | "center" | "right" }
  | { type: "table"; rows: string[][]; header?: boolean; size?: number; widths?: number[] }
  | { type: "image"; contentBase64: string; width?: number; align?: "left" | "center" | "right" }
  | { type: "pageBreak" };
type Input = {
  blocks: Block[];
  pageSize?: "A4" | "Letter" | "Legal";
  landscape?: boolean;
  margin?: number;
  fontSize?: number;
  title?: string;
  author?: string;
};
type Output = { contentBase64: string; pageCount: number; size: number };

const SIZES = { A4: [595.28, 841.89], Letter: [612, 792], Legal: [612, 1008] } as const;
const MAX_BASE64 = 6_990_508; // 5 MB of data
const GAP = 8;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function decodeBase64(text: string, what: string): Uint8Array {
  const clean = text.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw fail("invalid_input", `${what} is not base64`);
  return new Uint8Array(Buffer.from(clean, "base64"));
}

// Helvetica speaks WinAnsi: a character it cannot draw becomes "?" instead of failing the whole document.
function drawable(font: PDFFont, text: string): string {
  const known = new Set(font.getCharacterSet());
  return [...text.replace(/\t/g, "    ")].map((ch) => (ch === "\n" || known.has(ch.codePointAt(0)!) ? ch : "?")).join("");
}

function wrap(font: PDFFont, size: number, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of drawable(font, text).split("\n")) {
    let line = "";
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      // A word wider than the line is cut where it no longer fits.
      while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    lines.push(line);
  }
  return lines;
}

class Layout {
  page!: PDFPage;
  y = 0;
  // Written out, not as parameter properties: Node.js only strips types.
  readonly doc: PDFDocument;
  readonly size: [number, number];
  readonly margin: number;
  constructor(doc: PDFDocument, size: [number, number], margin: number) {
    this.doc = doc;
    this.size = size;
    this.margin = margin;
    this.newPage();
  }
  get width() {
    return this.size[0] - 2 * this.margin;
  }
  newPage() {
    this.page = this.doc.addPage(this.size);
    this.y = this.size[1] - this.margin;
  }
  // Room for `height` points below y, on a fresh page if this one is short (unless it is already fresh).
  room(height: number) {
    if (this.y - height < this.margin && this.y < this.size[1] - this.margin) this.newPage();
  }
  x(width: number, align?: "left" | "center" | "right") {
    if (align === "center") return this.margin + (this.width - width) / 2;
    if (align === "right") return this.margin + this.width - width;
    return this.margin;
  }
}

function text(l: Layout, font: PDFFont, size: number, body: string, align?: "left" | "center" | "right") {
  const lead = size * 1.25;
  for (const line of wrap(font, size, body, l.width)) {
    l.room(lead);
    l.page.drawText(line, { x: l.x(font.widthOfTextAtSize(line, size), align), y: l.y - size, size, font });
    l.y -= lead;
  }
  l.y -= GAP;
}

function table(l: Layout, fonts: { regular: PDFFont; bold: PDFFont }, b: Extract<Block, { type: "table" }>, base: number) {
  const size = b.size ?? Math.max(base - 1, 6);
  const cols = Math.max(...b.rows.map((r) => r.length), 1);
  const weights = b.widths?.length === cols ? b.widths : Array(cols).fill(1);
  const total = weights.reduce((a, w) => a + w, 0);
  const widths = weights.map((w) => (l.width * w) / total);
  const pad = 3;
  const lead = size * 1.2;
  b.rows.forEach((row, i) => {
    const font = b.header && i === 0 ? fonts.bold : fonts.regular;
    const cells = widths.map((w, c) => wrap(font, size, row[c] ?? "", Math.max(w - 2 * pad, 1)));
    const height = Math.max(...cells.map((c) => c.length)) * lead + 2 * pad;
    l.room(height);
    let x = l.margin;
    cells.forEach((lines, c) => {
      l.page.drawRectangle({ x, y: l.y - height, width: widths[c]!, height, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
      lines.forEach((line, k) => l.page.drawText(line, { x: x + pad, y: l.y - pad - size - k * lead, size, font }));
      x += widths[c]!;
    });
    l.y -= height;
  });
  l.y -= GAP;
}

async function embed(doc: PDFDocument, base64: string): Promise<PDFImage> {
  const bytes = decodeBase64(base64, "the image's contentBase64");
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!png && !jpg) throw fail("invalid_input", "an image block must be a PNG or a JPEG");
  try {
    return png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch (e) {
    throw fail("invalid_input", `the image cannot be read: ${(e as Error).message}`);
  }
}

function image(l: Layout, img: PDFImage, b: Extract<Block, { type: "image" }>) {
  const maxH = l.size[1] - 2 * l.margin;
  let width = Math.min(b.width ?? img.width, l.width);
  let height = (img.height * width) / img.width;
  if (height > maxH) {
    width = (width * maxH) / height;
    height = maxH;
  }
  l.room(height);
  l.page.drawImage(img, { x: l.x(width, b.align), y: l.y - height, width, height });
  l.y -= height + GAP;
}

export default async function execute(input: Input): Promise<Output> {
  const doc = await PDFDocument.create();
  if (input.title) doc.setTitle(input.title);
  if (input.author) doc.setAuthor(input.author);
  doc.setProducer("BLOK pdf/create@1");
  const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const [w, h] = SIZES[input.pageSize ?? "A4"];
  const l = new Layout(doc, input.landscape ? [h, w] : [w, h], input.margin ?? 50);
  if (l.width < 50) throw fail("invalid_input", "the margin leaves no room on the page");
  const base = input.fontSize ?? 11;
  for (const b of input.blocks) {
    if (b.type === "title") text(l, fonts.bold, b.size ?? base * 2, b.text);
    else if (b.type === "paragraph") text(l, b.bold ? fonts.bold : fonts.regular, b.size ?? base, b.text, b.align);
    else if (b.type === "table") table(l, fonts, b, base);
    else if (b.type === "image") image(l, await embed(doc, b.contentBase64), b);
    else if (b.type === "pageBreak") l.newPage();
  }
  const bytes = await doc.save();
  const contentBase64 = Buffer.from(bytes).toString("base64");
  if (contentBase64.length > MAX_BASE64) throw fail("too_large", `the PDF has ${bytes.length} bytes, over 5 MB`);
  return { contentBase64, pageCount: doc.getPageCount(), size: bytes.length };
}
