// pdf/extract-text@1: the text of a PDF, page by page, with unpdf (pdf.js built for servers: no DOM, no worker thread).
// Pure: no connection, no effect. A scanned page (an image) has no text: it answers "" for that page (no OCR).
import { getDocumentProxy } from "unpdf";

type Input = { contentBase64: string; pages?: number[]; maxPages?: number };
type Page = { page: number; text: string };
type Output = { pageCount: number; pages: Page[]; text: string; chars: number };

const MAX_TEXT = 5_000_000; // characters answered, all pages together

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function pdfBytes(text: string): Uint8Array {
  const clean = text.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw fail("invalid_pdf", "contentBase64 is not base64");
  const bytes = new Uint8Array(Buffer.from(clean, "base64"));
  if (!Buffer.from(bytes.subarray(0, 1024)).toString("latin1").includes("%PDF-")) throw fail("invalid_pdf", "contentBase64 is not a PDF");
  return bytes;
}

export default async function execute(input: Input): Promise<Output> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(pdfBytes(input.contentBase64), { verbosity: 0 });
  } catch (e) {
    const err = e as Error & { code?: unknown };
    if (typeof err.code === "string") throw err; // ours (pdf.js codes are numbers)
    if (err.name === "PasswordException") throw fail("encrypted_pdf", "the PDF is encrypted (password protected)");
    throw fail("invalid_pdf", `the PDF cannot be read: ${err.message}`);
  }
  try {
    const pageCount = pdf.numPages;
    let wanted = input.pages ?? Array.from({ length: pageCount }, (_, k) => k + 1);
    const outside = wanted.filter((p) => p > pageCount);
    if (outside.length) throw fail("invalid_input", `the PDF has ${pageCount} page(s): no page ${outside.join(", ")}`);
    if (input.maxPages) wanted = wanted.slice(0, input.maxPages);
    const pages: Page[] = [];
    let chars = 0;
    for (const page of wanted) {
      let text: string;
      try {
        const proxy = await pdf.getPage(page);
        const content = await proxy.getTextContent();
        text = joinItems(content.items as { str?: string; hasEOL?: boolean }[]);
        proxy.cleanup();
      } catch (e) {
        throw fail("invalid_pdf", `page ${page} cannot be read: ${(e as Error).message}`);
      }
      chars += text.length;
      if (chars > MAX_TEXT) throw fail("too_large", `the text passes ${MAX_TEXT} characters: ask for fewer pages`);
      pages.push({ page, text });
    }
    return { pageCount, pages, text: pages.map((p) => p.text).join("\n\n"), chars };
  } finally {
    await pdf.loadingTask.destroy(); // frees the document in this process (there is no worker)
  }
}

// pdf.js text items in reading order; hasEOL marks the end of a line.
function joinItems(items: { str?: string; hasEOL?: boolean }[]): string {
  let out = "";
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    out += item.str;
    if (item.hasEOL) out += "\n";
  }
  return out.replace(/[ \t]+\n/g, "\n").trim();
}

