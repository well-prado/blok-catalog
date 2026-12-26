// document/extract-text@1: the text of a PDF, Word (.docx), OpenDocument (.odt) or RTF file, told apart by its bytes.
// Pure: no connection, no effect, nothing touches a disk. What a file unpacks to is counted while it unpacks (unzip.ts),
// no XML entity of the file's own is ever read, and every loop below is one pass over the text.
import pdf from "./pdf.ts";
import { rtf } from "./rtf.ts";
import unzip from "./unzip.ts";
import { odt, word } from "./xml.ts";

type Kind = "pdf" | "docx" | "odt" | "rtf";
type Output = { kind: Kind; text: string; chars: number; pageCount: number | null };

const MAX_TEXT = 5_000_000;
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const part = async (contentBase64: string, name: string) =>
  (await unzip({ contentBase64, only: name, text: true })).files.find((f) => f.name === name)?.text;
const xmlOf = (text: string | undefined, what: string) => {
  if (text === undefined) throw fail("invalid_input", `the file has no ${what}: it is damaged`);
  return text;
};

async function zipped(contentBase64: string): Promise<{ kind: Kind; text: string; pageCount: number | null }> {
  const mime = (await part(contentBase64, "mimetype"))?.trim() ?? "";
  if (mime.startsWith("application/vnd.oasis.opendocument.text")) {
    if (/encryption-data/.test((await part(contentBase64, "META-INF/manifest.xml")) ?? "")) throw fail("encrypted_document", "the document is locked with a password");
    const pages = /meta:page-count="(\d{1,6})"/.exec((await part(contentBase64, "meta.xml")) ?? "")?.[1];
    return { kind: "odt", text: odt(xmlOf(await part(contentBase64, "content.xml"), "content")), pageCount: Number(pages) || null };
  }
  // Word's main part has any name: the package's first list of relations says which.
  const relations = ((await part(contentBase64, "_rels/.rels")) ?? "").slice(0, 100_000);
  const main = relations.split("<").find((tag) => tag.startsWith("Relationship ") && tag.includes('/officeDocument"'));
  const name = /\bTarget="\/?([^"]+)"/.exec(main ?? "")?.[1];
  if (!name?.startsWith("word/")) throw fail("invalid_input", "this is a ZIP file, but not a Word (.docx) or OpenDocument (.odt) text");
  const notes = await Promise.all(["word/footnotes.xml", "word/endnotes.xml"].map((n) => part(contentBase64, n)));
  const text = [xmlOf(await part(contentBase64, name), "text"), ...notes.filter((n) => n !== undefined)].map(word).filter(Boolean).join("\n");
  const pages = /<Pages>(\d{1,6})<\/Pages>/.exec((await part(contentBase64, "docProps/app.xml")) ?? "")?.[1];
  return { kind: "docx", text, pageCount: Number(pages) || null };
}

async function read(contentBase64: string) {
  const bytes = Buffer.from(contentBase64, "base64");
  if (bytes.subarray(0, 1024).includes("%PDF-")) {
    const { text, pageCount } = await pdf({ contentBase64 });
    return { kind: "pdf" as const, text, pageCount };
  }
  if (bytes.subarray(0, 4).equals(Buffer.from("PK\x03\x04", "latin1"))) return zipped(contentBase64);
  if (bytes.subarray(0, 5).toString("latin1") === "{\\rtf") return { kind: "rtf" as const, text: rtf(bytes.toString("latin1")), pageCount: null };
  // The old Office container: a .doc, or a .docx locked with a password.
  if (bytes.readUInt32BE(0) === 0xd0cf11e0) {
    if (bytes.includes(Buffer.from("EncryptedPackage", "utf16le"))) throw fail("encrypted_document", "the document is locked with a password");
    throw fail("invalid_input", "this is an old Word file (.doc): save it as .docx");
  }
  throw fail("invalid_input", "this is not a PDF, .docx, .odt or .rtf file");
}

export default async function execute(input: { contentBase64: string }): Promise<Output> {
  const contentBase64 = input.contentBase64.replace(/^data:[^,]{0,200};base64,/, "");
  try {
    if (Buffer.byteLength(contentBase64, "base64") < 8) throw fail("invalid_input", "the file is empty");
    const { kind, text: raw, pageCount } = await read(contentBase64);
    const text = kind === "pdf" ? raw : raw.replace(/\n{3,}/g, "\n\n").trim();
    if (text.length > MAX_TEXT) throw fail("too_large", `the text passes ${MAX_TEXT} characters`);
    return { kind, text, chars: text.length, pageCount };
  } catch (e: any) {
    if (e?.code === "invalid_pdf") throw fail("invalid_input", e.message);
    if (e?.code === "encrypted_pdf") throw fail("encrypted_document", e.message);
    throw e;
  }
}
