// pdf/merge@1: joins PDFs, in order, into one (optionally only some pages of each), with pdf-lib. Pure: no connection,
// no effect, no module-level state.
import { PDFDocument } from "pdf-lib";

type Input = { documents: { contentBase64: string; pages?: number[] }[]; title?: string };
type Output = { contentBase64: string; pageCount: number; size: number };

const MAX_BASE64 = 6_990_508; // 5 MB of data

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function pdfBytes(text: string, what: string): Uint8Array {
  const clean = text.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw fail("invalid_pdf", `${what} is not base64`);
  const bytes = new Uint8Array(Buffer.from(clean, "base64"));
  if (!Buffer.from(bytes.subarray(0, 1024)).toString("latin1").includes("%PDF-")) throw fail("invalid_pdf", `${what} is not a PDF`);
  return bytes;
}

async function loadPdf(text: string, what: string): Promise<PDFDocument> {
  const bytes = pdfBytes(text, what);
  let doc: PDFDocument;
  let pages: number;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
    pages = doc.getPageCount(); // a file with no page tree fails here, not in load
  } catch (e) {
    const message = (e as Error).message ?? "";
    if (/encrypted/i.test(message)) throw fail("encrypted_pdf", `${what} is encrypted (password protected)`);
    throw fail("invalid_pdf", `${what} cannot be read: ${message}`);
  }
  if (pages === 0) throw fail("invalid_pdf", `${what} has no pages`);
  return doc;
}

export default async function execute(input: Input): Promise<Output> {
  const out = await PDFDocument.create();
  if (input.title) out.setTitle(input.title);
  out.setProducer("BLOK pdf/merge@1");
  for (const [i, d] of input.documents.entries()) {
    const what = `documents[${i}]`;
    const src = await loadPdf(d.contentBase64, what);
    const count = src.getPageCount();
    const wanted = d.pages ?? Array.from({ length: count }, (_, k) => k + 1);
    const outside = wanted.filter((p) => p < 1 || p > count);
    if (outside.length) throw fail("invalid_input", `${what} has ${count} page(s): no page ${outside.join(", ")}`);
    let copied;
    try {
      copied = await out.copyPages(src, wanted.map((p) => p - 1));
    } catch (e) {
      throw fail("invalid_pdf", `${what}'s pages cannot be copied: ${(e as Error).message}`);
    }
    for (const page of copied) out.addPage(page);
  }
  const bytes = await out.save();
  const contentBase64 = Buffer.from(bytes).toString("base64");
  if (contentBase64.length > MAX_BASE64) throw fail("too_large", `the merged PDF has ${bytes.length} bytes, over 5 MB`);
  return { contentBase64, pageCount: out.getPageCount(), size: bytes.length };
}
