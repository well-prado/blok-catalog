// The text in the XML of a Word or an OpenDocument file, in one pass. An entity the file declares stays as it is written:
// only XML's own five and numbers are read, so a file cannot grow by expanding them.
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos));/g, (_, dec, hex, name) => {
    if (name) return NAMED[name]!;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

type Tag = { name: string; close: boolean; empty: boolean; attributes: string };

// Calls `tag` for each tag and `text` for what is between them.
function walk(xml: string, tag: (t: Tag) => void, text: (t: string) => void) {
  for (let at = 0; at < xml.length; ) {
    const open = xml.indexOf("<", at);
    if (open < 0) return text(xml.slice(at));
    if (open > at) text(xml.slice(at, open));
    const [start, end] = xml.startsWith("<!--", open) ? ["<!--", "-->"] : xml.startsWith("<![CDATA[", open) ? ["<![CDATA[", "]]>"] : ["<", ">"];
    const close = xml.indexOf(end, open + start.length);
    if (close < 0) return;
    const inside = xml.slice(open + start.length, close);
    at = close + end.length;
    if (start === "<![CDATA[") text(inside.replaceAll("&", "&amp;"));
    if (start !== "<") continue;
    const name = /^\/?([\w:.-]{1,100})/.exec(inside);
    if (name) tag({ name: name[1]!, close: inside[0] === "/", empty: inside.endsWith("/"), attributes: inside.slice(name[0].length) });
  }
}

// Lines, with a table's cells apart by a tab and each of its rows on one line.
class Lines {
  #out: string[] = [];
  add(text: string) {
    if (text) this.#out.push(text);
  }
  #drop(what: string) {
    while (this.#out.at(-1) === what) this.#out.pop();
  }
  cell() {
    this.#drop("\n");
    this.#out.push("\t");
  }
  row() {
    this.#drop("\t");
    this.#out.push("\n");
  }
  toString() {
    return this.#out.join("");
  }
}

// `skipped` tags and all they hold are left out.
function lines(xml: string, skipped: Set<string>, tag: (t: Tag, out: Lines) => void, text: (t: string, out: Lines) => void): string {
  const out = new Lines();
  let inside: string | null = null;
  let depth = 0;
  walk(xml, (t) => {
    if (inside) {
      if (t.name === inside && !t.empty) depth += t.close ? -1 : 1;
      if (depth === 0) inside = null;
      return;
    }
    if (skipped.has(t.name) && !t.close && !t.empty) return void ([inside, depth] = [t.name, 1]);
    tag(t, out);
  }, (s) => {
    if (!inside) text(s, out);
  });
  return out.toString();
}

// Text removed under "track changes" sits in w:delText, a field's code in w:instrText: only w:t is what is read on the page.
// A text box is there twice, the second time (mc:Fallback) for an old Word.
export function word(xml: string): string {
  let reading = false;
  return lines(xml, new Set(["mc:Fallback"]), (t, out) => {
    if (t.name === "w:t") reading = !t.close && !t.empty;
    else if (t.name === "w:tab" && !/w:val=/.test(t.attributes)) out.add("\t"); // with w:val it is a tab stop of a style
    else if (t.name === "w:br" || t.name === "w:cr") out.add("\n");
    else if (t.name === "w:noBreakHyphen") out.add("-");
    else if (t.name === "w:p" && (t.close || t.empty)) out.add("\n");
    else if (t.name === "w:tc" && t.close) out.cell();
    else if (t.name === "w:tr" && t.close) out.row();
  }, (s, out) => {
    if (reading) out.add(plain(s));
  });
}

const HIDDEN = new Set(["office:annotation", "text:tracked-changes", "office:font-face-decls", "office:automatic-styles", "office:scripts", "text:sequence-decls"]);
export function odt(xml: string): string {
  let depth = 0; // of paragraphs: a text box in one holds others
  return lines(xml, HIDDEN, (t, out) => {
    if (t.name === "text:p" || t.name === "text:h") {
      if (!t.empty) depth += t.close ? -1 : 1;
      if (t.close || t.empty) out.add("\n");
    } else if (t.name === "text:tab") out.add("\t");
    else if (t.name === "text:line-break") out.add("\n");
    else if (t.name === "text:s") out.add(" ".repeat(Math.min(Number(/text:c="(\d{1,4})"/.exec(t.attributes)?.[1] ?? 1), 1000)));
    else if (t.name === "table:table-cell" && (t.close || t.empty)) out.cell();
    else if (t.name === "table:table-row" && t.close) out.row();
  }, (s, out) => {
    if (depth > 0) out.add(plain(s.replace(/\s+/g, " ")));
  });
}
