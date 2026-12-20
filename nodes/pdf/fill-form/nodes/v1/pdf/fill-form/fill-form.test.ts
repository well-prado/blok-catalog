// pdf/fill-form@1 beyond its fill-form.test.json cases: the values land in the fields, read back with pdf-lib.
import { expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import execute from "./fill-form";

async function formPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const form = doc.getForm();
  form.createTextField("client.name").addToPage(page, { x: 10, y: 250, width: 200, height: 20 });
  form.createTextField("age").addToPage(page, { x: 220, y: 250, width: 50, height: 20 });
  const locked = form.createTextField("locked");
  locked.enableReadOnly();
  locked.addToPage(page, { x: 280, y: 250, width: 50, height: 20 });
  form.createCheckBox("agree").addToPage(page, { x: 10, y: 220, width: 15, height: 15 });
  const list = form.createOptionList("tags");
  list.addOptions(["a", "b", "c"]);
  list.enableMultiselect();
  list.addToPage(page, { x: 10, y: 120, width: 100, height: 80 });
  const color = form.createRadioGroup("color");
  color.addOptionToPage("red", page, { x: 10, y: 90, width: 15, height: 15 });
  color.addOptionToPage("blue", page, { x: 30, y: 90, width: 15, height: 15 });
  return Buffer.from(await doc.save()).toString("base64");
}
const reload = (b64: string) => PDFDocument.load(Buffer.from(b64, "base64")).then((d) => d.getForm());
const failure = (p: Promise<unknown>) => p.then(() => null, (e: any) => e);

test("the values land in the fields", async () => {
  const out = await execute({
    contentBase64: await formPdf(),
    fields: { "client.name": "Ana Souza", age: 42, agree: "yes", tags: ["a", "c"], color: "red" },
  });
  expect(out.filled).toEqual(["age", "agree", "client.name", "color", "tags"]);
  const form = await reload(out.contentBase64);
  expect(form.getTextField("client.name").getText()).toBe("Ana Souza");
  expect(form.getTextField("age").getText()).toBe("42");
  expect(form.getCheckBox("agree").isChecked()).toBe(true);
  expect(form.getOptionList("tags").getSelected()).toEqual(["a", "c"]);
  expect(form.getRadioGroup("color").getSelected()).toBe("red");
});

test("flatten leaves no field to edit", async () => {
  const out = await execute({ contentBase64: await formPdf(), fields: { "client.name": "Ana" }, flatten: true });
  expect((await reload(out.contentBase64)).getFields()).toHaveLength(0);
});

test("an unknown field lists the fields the PDF has", async () => {
  const e = await failure(execute({ contentBase64: await formPdf(), fields: { name: "Ana" } }));
  expect(e.code).toBe("invalid_input");
  expect(e.message).toContain('"client.name"');
  expect(e.message).toContain('"agree"');
});

test("wrong values answer invalid_input in words a caller can act on", async () => {
  const pdf = await formPdf();
  for (const [fields, says] of [
    [{ agree: "maybe" }, "checkbox"],
    [{ color: "green" }, '"red"'],
    [{ color: ["red", "blue"] }, "one option"],
    [{ "client.name": ["x"] }, "text field"],
    [{ locked: "x" }, "read-only"],
    [{ "client.name": "東京" }, "cannot draw"],
  ] as const) {
    const e = await failure(execute({ contentBase64: pdf, fields: fields as any }));
    expect(e?.code).toBe("invalid_input");
    expect(e.message).toContain(says);
  }
});
