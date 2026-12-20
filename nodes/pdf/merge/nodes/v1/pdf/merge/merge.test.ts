// pdf/merge@1 beyond its merge.test.json cases: the pages land in order, read back with pdf-lib.
import { expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import execute from "./merge";

// A PDF whose pages are as wide as the numbers given, so the merged order can be read back.
async function pdf(...widths: number[]) {
  const doc = await PDFDocument.create();
  for (const w of widths) doc.addPage([w, 100]);
  return Buffer.from(await doc.save()).toString("base64");
}
const widths = async (b64: string) => (await PDFDocument.load(Buffer.from(b64, "base64"))).getPages().map((p) => p.getWidth());

test("pages keep the documents' order, and pages picks and repeats", async () => {
  const out = await execute({ title: "Both", documents: [{ contentBase64: await pdf(101, 102) }, { contentBase64: await pdf(201, 202, 203), pages: [3, 1, 3] }] });
  expect(await widths(out.contentBase64)).toEqual([101, 102, 203, 201, 203]);
  expect(out.pageCount).toBe(5);
  expect(out.size).toBe(Buffer.from(out.contentBase64, "base64").length);
  expect((await PDFDocument.load(Buffer.from(out.contentBase64, "base64"))).getTitle()).toBe("Both");
});

test("one document alone is copied; a data: URL prefix and line breaks are accepted", async () => {
  const b64 = await pdf(150);
  const out = await execute({ documents: [{ contentBase64: `data:application/pdf;base64,${b64.replace(/(.{76})/g, "$1\n")}` }] });
  expect(await widths(out.contentBase64)).toEqual([150]);
});

test("the error names the document at fault", async () => {
  const e: any = await execute({ documents: [{ contentBase64: await pdf(100) }, { contentBase64: "JVBERi0xLjQKZ2FyYmFnZQ==" }] }).catch((e) => e);
  expect(e.code).toBe("invalid_pdf");
  expect(e.message).toContain("documents[1]");
});
