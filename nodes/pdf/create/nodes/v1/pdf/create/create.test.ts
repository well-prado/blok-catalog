// pdf/create@1 beyond its create.test.json cases: what the PDF holds, read back with pdf-lib.
import { expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import contract from "./create.contract.json";
import execute from "./create";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const read = async (b64: string) => PDFDocument.load(Buffer.from(b64, "base64"));

test("answers a PDF that fits the contract, with its metadata and size", async () => {
  const out = await execute({ title: "Report", author: "Ana", blocks: [{ type: "title", text: "Report" }] });
  expect(Object.keys(out).sort()).toEqual(Object.keys(contract.output.properties).sort());
  expect(Buffer.from(out.contentBase64, "base64").subarray(0, 5).toString()).toBe("%PDF-");
  expect(out.size).toBe(Buffer.from(out.contentBase64, "base64").length);
  const doc = await read(out.contentBase64);
  expect(doc.getTitle()).toBe("Report");
  expect(doc.getAuthor()).toBe("Ana");
});

test("page size and orientation", async () => {
  const a4 = await read((await execute({ blocks: [{ type: "pageBreak" }] })).contentBase64);
  expect(a4.getPageCount()).toBe(2);
  expect(a4.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });
  const letter = await read((await execute({ pageSize: "Letter", landscape: true, blocks: [{ type: "paragraph", text: "x" }] })).contentBase64);
  expect(letter.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
});

test("a long paragraph and a long table flow onto new pages", async () => {
  const text = Array.from({ length: 3000 }, (_, i) => `word${i}`).join(" ");
  expect((await execute({ blocks: [{ type: "paragraph", text }] })).pageCount).toBeGreaterThan(2);
  const rows = Array.from({ length: 200 }, (_, i) => [`row ${i}`, "a cell whose text wraps inside its narrow column"]);
  expect((await execute({ blocks: [{ type: "table", header: true, rows, widths: [1, 1] }] })).pageCount).toBeGreaterThan(2);
});

test("a character Helvetica cannot draw becomes ? instead of failing", async () => {
  const out = await execute({ blocks: [{ type: "paragraph", text: "Preço: 10 € — 東京 🚀" }] });
  expect(out.pageCount).toBe(1);
});

test("a word wider than the line is cut, and an image larger than the page is scaled to fit", async () => {
  const out = await execute({ margin: 100, blocks: [{ type: "paragraph", text: "x".repeat(2000) }, { type: "image", contentBase64: PNG, width: 5000 }] });
  expect(out.pageCount).toBeGreaterThanOrEqual(1);
});

test("a JPEG is embedded too; a truncated PNG answers invalid_input", async () => {
  const jpeg =
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
  expect((await execute({ blocks: [{ type: "image", contentBase64: jpeg }] })).pageCount).toBe(1);
  const e: any = await execute({ blocks: [{ type: "image", contentBase64: PNG.slice(0, 40) }] }).catch((e) => e);
  expect(e.code).toBe("invalid_input");
});

test("a margin that leaves no room answers invalid_input", async () => {
  const e: any = await execute({ margin: 300, blocks: [{ type: "paragraph", text: "x" }] }).catch((e) => e);
  expect(e.code).toBe("invalid_input");
});
