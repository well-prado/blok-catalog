// The text of an RTF file, in one pass over its bytes (read as latin1, one character a byte).
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Groups whose content is not the document's text. A group that starts with \* is one more a reader may not know.
const HIDDEN = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "objdata", "header", "headerl", "headerr", "headerf", "footer", "footerl", "footerr", "footerf",
  "listtable", "listoverridetable", "revtbl", "rsidtbl", "generator", "fldinst", "themedata", "colorschememapping", "datastore", "latentstyles", "xmlnstbl", "nonshppict", "bkmkstart", "bkmkend",
]);
const SAID: Record<string, string> = {
  par: "\n", line: "\n", sect: "\n", page: "\n", row: "\n", cell: "\t", nestcell: "\t", nestrow: "\n", tab: "\t", emdash: "—", endash: "–", bullet: "•",
  lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", emspace: " ", enspace: " ", "~": "\u00a0", _: "-", "\n": "\n", "\r": "\n", "{": "{", "}": "}", "\\": "\\",
};
// A font's \fcharset, as the encoding its bytes are in. The others follow the file's own code page.
const CHARSET: Record<number, string> = {
  0: "windows-1252", 77: "macintosh", 128: "shift_jis", 129: "euc-kr", 134: "gbk", 136: "big5", 161: "windows-1253", 162: "windows-1254", 163: "windows-1258",
  177: "windows-1255", 178: "windows-1256", 186: "windows-1257", 204: "windows-1251", 222: "windows-874", 238: "windows-1250",
};
const PAGE: Record<number, string> = { 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5", 10000: "macintosh", 65001: "utf-8", 874: "windows-874" };
const MAX_DEPTH = 10_000;

type Group = { hidden: boolean; skip: number; font: number };

export function rtf(source: string): string {
  const out: string[] = [];
  const fonts = new Map<number, string>();
  const decoders = new Map<string, TextDecoder>();
  let page = "windows-1252";
  let group: Group = { hidden: false, skip: 1, font: -1 };
  const above: Group[] = [];
  let table = -1; // how deep the font table's group is, while in it
  let fresh = false; // right after a "{"
  let toSkip = 0; // characters that repeat, for an old reader, the \u before them
  let bytes = ""; // waiting to be read in their encoding: a character may take two

  const flush = () => {
    if (!bytes) return;
    const encoding = fonts.get(group.font) ?? page;
    if (!decoders.has(encoding)) decoders.set(encoding, new TextDecoder(encoding));
    out.push(decoders.get(encoding)!.decode(Buffer.from(bytes, "latin1")));
    bytes = "";
  };
  const byte = (c: string) => {
    if (toSkip > 0) toSkip--;
    else if (!group.hidden) bytes += c;
  };
  const say = (text: string) => {
    if (toSkip > 0) return void toSkip--;
    if (group.hidden) return;
    flush();
    out.push(text);
  };
  const word = /([a-zA-Z]{1,32})(-?\d{1,10})? ?/y;

  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    const first = fresh;
    if (c === "{") {
      flush();
      if (above.length >= MAX_DEPTH) throw fail("invalid_input", "the RTF file nests too many groups");
      above.push(group);
      group = { ...group };
      [fresh, toSkip] = [true, 0];
      continue;
    }
    if (c === "}") {
      flush();
      if (above.length === table) table = -1;
      if (!above.length) break; // what follows the document is not of it
      group = above.pop()!;
      [fresh, toSkip] = [false, 0];
      continue;
    }
    if (c === "\r" || c === "\n") continue;
    fresh = false;
    if (c !== "\\") {
      byte(c);
      continue;
    }
    word.lastIndex = i + 1;
    const found = word.exec(source);
    if (!found) {
      const symbol = source[++i] ?? "";
      if (symbol === "'") {
        const code = parseInt(source.slice(i + 1, i + 3), 16);
        i += 2;
        if (Number.isFinite(code)) byte(String.fromCharCode(code));
      } else if (symbol === "*") group.hidden = true;
      else if (SAID[symbol] !== undefined) say(SAID[symbol]!);
      if (first && symbol === "*") fresh = true;
      continue;
    }
    i += found[0].length;
    const name = found[1]!;
    const n = found[2] === undefined ? null : Number(found[2]);
    if (name === "bin") i += Math.max(0, n ?? 0);
    else if (name === "u" && n !== null) {
      say(String.fromCharCode(n & 0xffff));
      toSkip = group.skip;
    } else if (name === "uc") group.skip = Math.min(Math.max(n ?? 1, 0), 10);
    else if (name === "ansicpg" && n) page = PAGE[n] ?? (n >= 1250 && n <= 1258 ? `windows-${n}` : page);
    else if (name === "f" && n !== null) {
      flush();
      group.font = n;
    } else if (name === "fcharset" && table >= 0 && n !== null && CHARSET[n] && n !== 0) fonts.set(group.font, CHARSET[n]!);
    else if (SAID[name] !== undefined) say(SAID[name]!);
    else if (first && HIDDEN.has(name)) {
      group.hidden = true;
      if (name === "fonttbl") table = above.length;
    }
  }
  flush();
  return out.join("").replace(/\t+\n/g, "\n");
}
