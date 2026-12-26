// zip/extract@1: a ZIP archive's files. Pure: no connection, no effect, nothing touches a disk. Sizes are counted while
// unpacking, so an archive that lies about them (a zip bomb) stops at the limit.
import { crc32, inflateRawSync } from "node:zlib";

type Input = { contentBase64: string; only?: string; text?: boolean };
type File = { name: string; size: number; contentBase64: string; text?: string };

const MAX_FILES = 1000;
const MAX_BYTES = 20 * 1024 * 1024;
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// The end record sits in the last 64 KB (a comment may follow it) and says where the list of files is.
function directory(zip: Buffer): { count: number; at: number } {
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 65_557); at--)
    if (zip.readUInt32LE(at) === 0x06054b50) return { count: zip.readUInt16LE(at + 10), at: zip.readUInt32LE(at + 16) };
  throw fail("invalid_input", "not a ZIP archive");
}

function unpack(packed: Buffer, method: number, name: string, room: number): Buffer {
  if (method !== 0 && method !== 8) throw fail("invalid_input", `${name} is packed in a way this node does not open (method ${method})`);
  if (method === 0 && packed.length > room) throw fail("too_large", "the files are over 20 MB unpacked");
  if (method === 0) return packed;
  try {
    return inflateRawSync(packed, { maxOutputLength: Math.max(room, 1) });
  } catch (e: any) {
    if (e?.code === "ERR_BUFFER_TOO_LARGE") throw fail("too_large", "the files are over 20 MB unpacked");
    throw fail("invalid_input", `${name} is damaged`);
  }
}

function extract(zip: Buffer, { only, text }: Input): File[] {
  let { count, at } = directory(zip);
  if (count > MAX_FILES) throw fail("too_large", `the archive has ${count} files; this node opens up to ${MAX_FILES}`);
  const files: File[] = [];
  let room = MAX_BYTES;
  for (; count > 0; count--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw fail("invalid_input", "the archive is damaged");
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, nameEnd).replaceAll("\\", "/");
    const [flags, method, sum, size, local] = [zip.readUInt16LE(at + 8), zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 16), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 42)];
    at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (name.endsWith("/") || (only && !name.endsWith(only))) continue;
    if (name.startsWith("/") || /^[A-Za-z]:/.test(name) || name.split("/").includes("..")) throw fail("invalid_input", `the name ${name} climbs out of the folder`);
    if (flags & 1) throw fail("invalid_input", `${name} is locked with a password`);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const bytes = unpack(zip.subarray(start, start + size), method, name, room);
    if (crc32(bytes) !== sum) throw fail("invalid_input", `${name} is damaged`);
    room -= bytes.length;
    files.push({ name, size: bytes.length, contentBase64: bytes.toString("base64"), ...(text ? { text: bytes.toString("utf8") } : {}) });
  }
  return files;
}

export default async function execute(input: Input): Promise<{ files: File[] }> {
  try {
    return { files: extract(Buffer.from(input.contentBase64, "base64"), input) };
  } catch (e: any) {
    // An offset outside the archive: it was cut or tampered with.
    if (e instanceof RangeError) throw fail("invalid_input", "the archive is damaged");
    throw e;
  }
}
