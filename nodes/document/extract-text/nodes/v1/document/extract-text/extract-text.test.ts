// What document/extract-text@1 reads, and what a file made to hurt it gets. The .test.json beside it holds files written
// by LibreOffice.
import { expect, test } from "bun:test";
import { crc32, deflateRawSync } from "node:zlib";
import extract from "./extract-text";

function zip(files: Record<string, string | Buffer>, flags = 0): string {
  const [parts, list]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const bytes = Buffer.from(content as string);
    const packed = deflateRawSync(bytes);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(bytes), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(1, 24); // it lies about what it unpacks to
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, Buffer.from(name), packed);
    list.push(entry, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]).toString("base64");
}
const RELS = '<Relationships><Relationship Id="r2" Type="http://x/extended-properties" Target="docProps/app.xml"/><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document2.xml"/></Relationships>';
const docx = (body: string, more: Record<string, string> = {}) => zip({ "_rels/.rels": RELS, "word/document2.xml": `<w:document><w:body>${body}</w:body></w:document>`, ...more });
const odt = (body: string, more: Record<string, string> = {}) => zip({ mimetype: "application/vnd.oasis.opendocument.text", "content.xml": `<office:document-content><office:body><office:text>${body}</office:text></office:body></office:document-content>`, ...more });
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const rtf = (body: string) => Buffer.from(`{\\rtf1\\ansi\\ansicpg1252${body}}`, "latin1").toString("base64");
const textOf = async (contentBase64: string) => (await extract({ contentBase64 })).text;
const codeOf = async (contentBase64: string) => (await extract({ contentBase64 }).catch((e) => e)).code;

test("Word: what is read on the page, without what was deleted, field codes or a text box twice", async () => {
  const body = `${p("One &amp; two &#233;")}<w:p><w:r><w:t>kept</w:t></w:r><w:del><w:r><w:delText> gone</w:delText></w:r></w:del><w:r><w:instrText> PAGE </w:instrText></w:r></w:p>
    <w:p><mc:AlternateContent><mc:Choice><w:t>box</w:t></mc:Choice><mc:Fallback><w:t>box</w:t></mc:Fallback></mc:AlternateContent></w:p>`;
  expect(await extract({ contentBase64: docx(body, { "word/footnotes.xml": `<w:footnotes>${p("a note")}</w:footnotes>`, "docProps/app.xml": "<Properties><Pages>7</Pages></Properties>" }) }))
    .toEqual({ kind: "docx", text: "One & two é\nkept\nbox\n\na note", chars: 28, pageCount: 7 });
});

test("OpenDocument: spaces, tabs and lines, without comments or tracked deletions", async () => {
  const body = `<text:tracked-changes><text:p>gone</text:p></text:tracked-changes><text:h>Title</text:h>
    <text:p>a<text:s text:c="3"/>b<text:tab/>c<text:line-break/>d<office:annotation><text:p>a comment</text:p></office:annotation></text:p>`;
  expect(await textOf(odt(body))).toBe("Title\na   b\tc\nd");
});

test("RTF: code pages, Unicode with its replacement skipped, hidden groups and binary data", async () => {
  expect(await textOf(rtf("Ol\\'e1 \\u8364?5\\par{\\uc2\\u233\\'c3\\'a9}t{\\*\\secret no}{\\pict\\bin5 }}}}} ffd8}{\\footer page}\\{end\\}"))).toBe("Olá €5\nét{end}");
  expect(await textOf(rtf("{\\fonttbl{\\f0 Arial;}{\\f1\\fcharset204 Arial Cyr;}}\\f1\\'cf\\'f0\\f0\\'e9"))).toBe("Прé");
});

test("a locked file, and files of other kinds", async () => {
  expect(await codeOf(odt("", { "META-INF/manifest.xml": "<manifest:encryption-data/>" }))).toBe("encrypted_document");
  const ole = Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.from("EncryptedPackage", "utf16le")]);
  expect(await codeOf(ole.toString("base64"))).toBe("encrypted_document");
  expect(await codeOf(ole.subarray(0, 8).toString("base64"))).toBe("invalid_input");
  for (const other of [zip({ "a.txt": "x" }), zip({ "_rels/.rels": RELS.replace("word/document2.xml", "xl/workbook.xml") }), Buffer.from("just some text").toString("base64"), "AAAA", Buffer.from("PK\x03\x04 cut").toString("base64"), Buffer.from("%PDF-1.7 cut").toString("base64")])
    expect(await codeOf(other)).toBe("invalid_input");
});

test("a file made to grow or to hang is refused or read in time", async () => {
  const started = performance.now();
  expect(await codeOf(docx(p("0".repeat(30_000_000))))).toBe("too_large"); // 30 KB that unpack to 30 MB
  expect(await codeOf(docx(p("0".repeat(6_000_000))))).toBe("too_large");
  // An entity that would multiply stays as it is written.
  expect(await textOf(zip({ "_rels/.rels": RELS, "word/document2.xml": `<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>${p("&b;")}` }))).toBe("&b;");
  expect(await textOf(docx("<".repeat(5_000_000)))).toBe("");
  expect(await textOf(docx("<w:p>".repeat(3_000_000)))).toBe("");
  expect(await textOf(odt(`<text:p>${'<text:s text:c="9999"/>'.repeat(3000)}x</text:p>`))).toBe("x");
  expect(await codeOf(zip({ "_rels/.rels": `<Relationship ${'/officeDocument" '.repeat(500_000)}`, "word/document2.xml": "" }))).toBe("invalid_input");
  expect(await codeOf(rtf("{".repeat(4_000_000)))).toBe("invalid_input");
  expect((await textOf(rtf("{\\f1 a}".repeat(700_000)))).length).toBe(700_000);
  expect(performance.now() - started).toBeLessThan(10_000);
}, 20_000);
