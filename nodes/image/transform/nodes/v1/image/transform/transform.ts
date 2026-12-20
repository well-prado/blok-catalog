// image/transform@1: crop, resize and re-encode an image with sharp (libvips). sharp is loaded only after the input is
// checked, so a refused input answers invalid_input even where sharp is not installed. Pure: no connection, no effect;
// sharp's pipelines share nothing, so it is safe across concurrent requests.

type Input = {
  contentBase64: string;
  crop?: { left: number; top: number; width: number; height: number };
  resize?: { width?: number; height?: number; fit?: "cover" | "contain" | "inside" | "outside" | "fill"; withoutEnlargement?: boolean };
  format?: Format;
  quality?: number;
};
type Format = "webp" | "avif" | "png" | "jpeg";
type Output = { contentBase64: string; format: Format; mimeType: string; width: number; height: number; bytes: number };

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 50_000_000;
const MIME: Record<Format, string> = { webp: "image/webp", avif: "image/avif", png: "image/png", jpeg: "image/jpeg" };

const bad = (message: string) => Object.assign(new Error(message), { code: "invalid_input" });

export function decode(text: string): Buffer {
  const b64 = text.replace(/^data:[^,]*;base64,/i, "").replace(/\s+/g, "");
  if (!b64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) throw bad("contentBase64 is not base64");
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length > MAX_BYTES) throw bad("the image is over 5 MB");
  return bytes;
}

// The formats libvips reads here, by their first bytes: refuse anything else before loading sharp.
export function sniff(b: Buffer): string | null {
  const s = (at: number, n: number) => b.toString("latin1", at, at + n);
  if (s(0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return "webp";
  if (s(0, 6) === "GIF87a" || s(0, 6) === "GIF89a") return "gif";
  if (s(4, 4) === "ftyp" && /^(avif|avis|mif1|heic|heix)/.test(s(8, 4))) return "avif";
  if (s(0, 4) === "II*\0" || s(0, 4) === "MM\0*") return "tiff";
  return null;
}

export function check(input: Input): { bytes: Buffer; from: string } {
  const bytes = decode(String(input.contentBase64 ?? ""));
  const from = sniff(bytes);
  if (!from) throw bad("not a JPEG, PNG, WebP, AVIF, GIF or TIFF image");
  if (input.resize && !input.resize.width && !input.resize.height) throw bad("resize needs width, height or both");
  if (input.quality !== undefined && input.format === "png") throw bad("quality is for webp, avif and jpeg, not png");
  return { bytes, from };
}

async function loadSharp(): Promise<any> {
  try {
    // @ts-ignore: sharp is the app's package (node.json dependencies); the catalog does not install it.
    return (await import("sharp")).default;
  } catch {
    throw new Error("image/transform@1 needs the sharp package: add it to the app (bun add sharp@^0.33)");
  }
}

export default async function execute(input: Input): Promise<Output> {
  const { bytes, from } = check(input);
  const sharp = await loadSharp();
  const format: Format = input.format ?? ((["webp", "avif", "png", "jpeg"] as string[]).includes(from) ? (from as Format) : "png");
  try {
    let img = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "error" }).rotate();
    if (input.crop) {
      // The crop is in the upright image: EXIF orientations 5 to 8 swap width and height.
      const meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
      const swap = (meta.orientation ?? 1) >= 5;
      const width = swap ? meta.height : meta.width;
      const height = swap ? meta.width : meta.height;
      const c = input.crop;
      if (c.left + c.width > width || c.top + c.height > height)
        throw bad(`crop ${c.left},${c.top} ${c.width}x${c.height} is outside the ${width}x${height} image`);
      img = img.extract(c); // after rotate(): taken from the upright image, before the resize below
    }
    if (input.resize) {
      const r = input.resize;
      img = img.resize({ width: r.width, height: r.height, fit: r.fit ?? "inside", withoutEnlargement: r.withoutEnlargement ?? true });
    }
    const q = input.quality === undefined ? {} : { quality: input.quality };
    img = format === "png" ? img.png() : format === "jpeg" ? img.jpeg(q) : format === "webp" ? img.webp(q) : img.avif(q);
    const { data, info } = await img.toBuffer({ resolveWithObject: true });
    return { contentBase64: data.toString("base64"), format, mimeType: MIME[format], width: info.width, height: info.height, bytes: data.length };
  } catch (e: any) {
    if (e?.code === "invalid_input") throw e;
    // libvips' own words: a corrupt file, too many pixels, a crop it cannot take.
    throw bad(`the image could not be transformed: ${String(e?.message ?? e).split("\n")[0]}`);
  }
}
