// image/info@1: an image's format, size and metadata read from its header, with no package and no decoding; and the
// same bytes without EXIF/XMP/text metadata when asked. Pure: no connection, no effect, safe to share across requests.
// Not covered: the EXIF orientation is not applied (a portrait photo stored sideways reports its stored width and
// height), ICC colour profiles are kept, and formats other than PNG, JPEG, WebP and GIF (AVIF, HEIC, TIFF, SVG) are refused.

type Input = { contentBase64: string; stripMetadata?: boolean };
type Format = "png" | "jpeg" | "webp" | "gif";
type Output = {
  format: Format;
  mimeType: string;
  width: number;
  height: number;
  bytes: number;
  animated?: boolean;
  hasMetadata: boolean;
  contentBase64?: string;
  strippedBytes?: number;
};
type Parsed = { format: Format; width: number; height: number; animated: boolean; hasMetadata: boolean; strip: () => Uint8Array };

const MAX_BYTES = 5 * 1024 * 1024;
const MIME: Record<Format, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

const bad = (message: string) => Object.assign(new Error(message), { code: "invalid_input" });
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const be32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
const be16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const le16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const le24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
const le32 = (b: Uint8Array, at: number) => (le16(b, at) | (le16(b, at + 2) << 16)) >>> 0;
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export function decode(text: string): Uint8Array {
  const b64 = text.replace(/^data:[^,]*;base64,/i, "").replace(/\s+/g, "");
  if (!b64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) throw bad("contentBase64 is not base64");
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (bytes.length > MAX_BYTES) throw bad("the image is over 5 MB");
  return bytes;
}

// PNG: IHDR gives the size; eXIf and the text chunks are metadata; acTL means APNG.
function png(b: Uint8Array): Parsed {
  if (b.length < 24 || ascii(b, 12, 4) !== "IHDR") throw bad("a PNG without IHDR");
  const META = new Set(["eXIf", "tEXt", "zTXt", "iTXt"]);
  const chunks: { type: string; start: number; end: number }[] = [];
  for (let at = 8; at + 12 <= b.length; ) {
    const len = be32(b, at);
    const type = ascii(b, at + 4, 4);
    const end = at + 12 + len;
    if (end > b.length) throw bad("a PNG chunk runs past the end");
    chunks.push({ type, start: at, end });
    at = end;
    if (type === "IEND") break;
  }
  return {
    format: "png",
    width: be32(b, 16),
    height: be32(b, 20),
    animated: chunks.some((c) => c.type === "acTL"),
    hasMetadata: chunks.some((c) => META.has(c.type)),
    strip: () => concat([b.subarray(0, 8), ...chunks.filter((c) => !META.has(c.type)).map((c) => b.subarray(c.start, c.end))]),
  };
}

// JPEG: walk the segments to the first SOFn; APP1 (EXIF or XMP) and COM are metadata.
function jpeg(b: Uint8Array): Parsed {
  let width = 0;
  let height = 0;
  let hasMetadata = false;
  const drop: [number, number][] = [];
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) throw bad("a JPEG segment does not start with 0xFF");
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // start of scan: the header is over
    const len = be16(b, at + 2);
    if (at + 2 + len > b.length) throw bad("a JPEG segment runs past the end");
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && !width) {
      height = be16(b, at + 5);
      width = be16(b, at + 7);
    }
    if (marker === 0xe1 || marker === 0xfe) {
      hasMetadata = true;
      drop.push([at, at + 2 + len]);
    }
    at += 2 + len;
  }
  if (!width || !height) throw bad("a JPEG without a frame header");
  const strip = () => {
    const parts: Uint8Array[] = [];
    let from = 0;
    for (const [s, e] of drop) {
      parts.push(b.subarray(from, s));
      from = e;
    }
    parts.push(b.subarray(from));
    return concat(parts);
  };
  return { format: "jpeg", width, height, animated: false, hasMetadata, strip };
}

// WebP: RIFF chunks; VP8 / VP8L / VP8X give the size; EXIF and XMP chunks are metadata (and VP8X flags them).
function webp(b: Uint8Array): Parsed {
  const chunks: { type: string; start: number; end: number }[] = [];
  for (let at = 12; at + 8 <= b.length; ) {
    const len = le32(b, at + 4);
    const end = at + 8 + len + (len & 1);
    chunks.push({ type: ascii(b, at, 4), start: at, end: Math.min(end, b.length) });
    at = end;
  }
  const first = chunks[0];
  if (!first) throw bad("a WebP with no chunk");
  const d = first.start + 8;
  let width: number;
  let height: number;
  if (first.type === "VP8X") {
    width = le24(b, d + 4) + 1;
    height = le24(b, d + 7) + 1;
  } else if (first.type === "VP8L") {
    const bits = le32(b, d + 1);
    width = (bits & 0x3fff) + 1;
    height = ((bits >> 14) & 0x3fff) + 1;
  } else if (first.type === "VP8 ") {
    width = le16(b, d + 6) & 0x3fff;
    height = le16(b, d + 8) & 0x3fff;
  } else throw bad(`a WebP starting with an unknown chunk ${first.type}`);
  const META = new Set(["EXIF", "XMP "]);
  const strip = () => {
    const kept = chunks.filter((c) => !META.has(c.type)).map((c) => b.slice(c.start, c.end));
    if (kept[0] && first.type === "VP8X") kept[0][8] = kept[0][8]! & ~0x0c; // clear the EXIF (0x08) and XMP (0x04) flags
    const body = concat(kept);
    const head = b.slice(0, 12);
    new DataView(head.buffer).setUint32(4, body.length + 4, true);
    return concat([head, body]);
  };
  return {
    format: "webp",
    width,
    height,
    animated: chunks.some((c) => c.type === "ANMF"),
    hasMetadata: chunks.some((c) => META.has(c.type)),
    strip,
  };
}

// GIF: the logical screen size; more than one image descriptor is an animation. GIF has no EXIF: nothing to strip.
function gif(b: Uint8Array): Parsed {
  let frames = 0;
  for (let i = 13; i < b.length && frames < 2; i++) if (b[i] === 0x2c && b[i - 1] === 0x00) frames++;
  return { format: "gif", width: le16(b, 6), height: le16(b, 8), animated: frames > 1, hasMetadata: false, strip: () => b };
}

export function parse(b: Uint8Array): Parsed {
  if (b.length >= 8 && be32(b, 0) === 0x89504e47 && be32(b, 4) === 0x0d0a1a0a) return png(b);
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
  if (b.length >= 16 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return webp(b);
  if (b.length >= 10 && (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a")) return gif(b);
  throw bad("not a PNG, JPEG, WebP or GIF image");
}

const toBase64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

export default async function execute(input: Input): Promise<Output> {
  const bytes = decode(String(input.contentBase64 ?? ""));
  const p = parse(bytes);
  if (!p.width || !p.height) throw bad(`a ${p.format} image with no size in its header`);
  const out: Output = {
    format: p.format,
    mimeType: MIME[p.format],
    width: p.width,
    height: p.height,
    bytes: bytes.length,
    animated: p.animated,
    hasMetadata: p.hasMetadata,
  };
  if (input.stripMetadata) {
    const clean = p.hasMetadata ? p.strip() : bytes;
    out.contentBase64 = toBase64(clean);
    out.strippedBytes = clean.length;
  }
  return out;
}
