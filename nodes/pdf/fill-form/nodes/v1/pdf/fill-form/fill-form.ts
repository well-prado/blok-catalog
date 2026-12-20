// pdf/fill-form@1: fills a PDF's AcroForm fields by name (text, checkbox, radio group, dropdown, option list) with
// pdf-lib, optionally flattening the form so nobody can change the values. Pure: no connection, no effect, no
// module-level state.
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  type PDFField,
} from "pdf-lib";

type Value = string | number | boolean | string[];
type Input = { contentBase64: string; fields: Record<string, Value>; flatten?: boolean };
type Output = { contentBase64: string; pageCount: number; size: number; filled: string[] };

const MAX_BASE64 = 6_990_508; // 5 MB of data

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

async function load(text: string): Promise<PDFDocument> {
  const clean = text.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw fail("invalid_pdf", "contentBase64 is not base64");
  const bytes = new Uint8Array(Buffer.from(clean, "base64"));
  if (!Buffer.from(bytes.subarray(0, 1024)).toString("latin1").includes("%PDF-")) throw fail("invalid_pdf", "contentBase64 is not a PDF");
  let doc: PDFDocument;
  let pages: number;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
    pages = doc.getPageCount(); // a file with no page tree fails here, not in load
  } catch (e) {
    const message = (e as Error).message ?? "";
    if (/encrypted/i.test(message)) throw fail("encrypted_pdf", `the PDF is encrypted (password protected)`);
    throw fail("invalid_pdf", `the PDF cannot be read: ${message}`);
  }
  if (pages === 0) throw fail("invalid_pdf", `the PDF has no pages`);
  return doc;
}

const kind = (f: PDFField) =>
  f instanceof PDFTextField ? "text" : f instanceof PDFCheckBox ? "checkbox" : f instanceof PDFRadioGroup ? "radio"
    : f instanceof PDFDropdown ? "dropdown" : f instanceof PDFOptionList ? "list" : "other";

function choose(name: string, value: Value, options: string[], many: boolean): string[] {
  const picked = Array.isArray(value) ? value : [String(value)];
  if (!many && picked.length !== 1) throw fail("invalid_input", `field "${name}" takes one option`);
  const unknown = picked.filter((v) => !options.includes(v));
  if (unknown.length) throw fail("invalid_input", `field "${name}" has no option ${JSON.stringify(unknown[0])}: its options are ${JSON.stringify(options)}`);
  return picked;
}

function fill(field: PDFField, name: string, value: Value) {
  if (field instanceof PDFTextField) {
    if (Array.isArray(value)) throw fail("invalid_input", `field "${name}" is a text field: give a string`);
    const text = String(value);
    const max = field.getMaxLength();
    if (max !== undefined && text.length > max) throw fail("invalid_input", `field "${name}" takes at most ${max} characters`);
    field.setText(text);
  } else if (field instanceof PDFCheckBox) {
    const on = value === true || (typeof value === "string" && /^(true|yes|on|1|x)$/i.test(value)) || value === 1;
    const off = value === false || (typeof value === "string" && /^(false|no|off|0|)$/i.test(value)) || value === 0;
    if (!on && !off) throw fail("invalid_input", `field "${name}" is a checkbox: give true or false`);
    if (on) field.check();
    else field.uncheck();
  } else if (field instanceof PDFRadioGroup) field.select(choose(name, value, field.getOptions(), false)[0]!);
  else if (field instanceof PDFDropdown) {
    const options = field.getOptions();
    const picked = field.isEditable() && !Array.isArray(value) ? [String(value)] : choose(name, value, options, field.isMultiselect());
    field.select(picked.length === 1 ? picked[0]! : picked);
  } else if (field instanceof PDFOptionList) {
    const picked = choose(name, value, field.getOptions(), field.isMultiselect());
    field.select(picked.length === 1 ? picked[0]! : picked);
  } else throw fail("invalid_input", `field "${name}" (a ${kind(field)} field) cannot be filled`);
}

export default async function execute(input: Input): Promise<Output> {
  const doc = await load(input.contentBase64);
  const form = doc.getForm();
  const byName = new Map(form.getFields().map((f) => [f.getName(), f]));
  const missing = Object.keys(input.fields).filter((n) => !byName.has(n));
  if (missing.length) {
    const have = [...byName.keys()];
    const list = have.length ? `its fields are ${JSON.stringify(have)}` : "it has no form fields";
    throw fail("invalid_input", `the PDF has no field ${missing.map((n) => JSON.stringify(n)).join(", ")}: ${list}`);
  }
  for (const [name, value] of Object.entries(input.fields)) {
    const field = byName.get(name)!;
    if (field.isReadOnly()) throw fail("invalid_input", `field "${name}" is read-only`);
    try {
      fill(field, name, value);
    } catch (e) {
      // pdf-lib draws the new value with Helvetica (WinAnsi): a character it cannot encode lands here.
      if ((e as { code?: string }).code) throw e;
      throw fail("invalid_input", `field "${name}": ${(e as Error).message}`);
    }
  }
  let bytes: Uint8Array;
  try {
    if (input.flatten) form.flatten();
    bytes = await doc.save();
  } catch (e) {
    const message = (e as Error).message ?? "";
    // The form's font (Helvetica, WinAnsi) draws the values when the PDF is written: a character it lacks fails here.
    if (/cannot encode/i.test(message)) throw fail("invalid_input", `a value has a character the form's font cannot draw: ${message}`);
    throw fail("invalid_pdf", `the filled form cannot be written: ${message}`);
  }
  const contentBase64 = Buffer.from(bytes).toString("base64");
  if (contentBase64.length > MAX_BASE64) throw fail("too_large", `the filled PDF has ${bytes.length} bytes, over 5 MB`);
  return { contentBase64, pageCount: doc.getPageCount(), size: bytes.length, filled: Object.keys(input.fields).sort() };
}
