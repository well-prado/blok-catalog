// sftp/put-file@1: writes one file, up to 5 MB. The bytes go to a hidden file beside it, renamed at the end, so whoever
// watches the folder never picks up half a file. Writing the same file again leaves the same file: a replay is safe.
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { MAX_BYTES, fail, pathOf, session, type Client, type Ctx } from "../lib/sftp.ts";

type Input = { key: string; body?: string; contentBase64?: string; createFolders?: boolean; direct?: boolean };
type Output = { key: string; size: number };

// posix-rename is OpenSSH's own and replaces the file in one move; a server without it needs the old file gone first.
async function replace(sftp: Client, from: string, to: string) {
  try {
    await sftp.posixRename(from, to);
  } catch (e: any) {
    if (e?.code === 2 || e?.code === 3) throw e;
    if (await sftp.exists(to)) await sftp.delete(to);
    await sftp.rename(from, to);
  }
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.body === undefined) === (input.contentBase64 === undefined)) throw fail("invalid_input", "give body or contentBase64, one of them");
  const bytes = input.body !== undefined ? Buffer.from(input.body, "utf8") : Buffer.from(input.contentBase64!, "base64");
  if (bytes.length > MAX_BYTES) throw fail("sftp_too_large", `the file has ${bytes.length} bytes; the most is ${MAX_BYTES}`);
  const path = pathOf(ctx, input.key);
  const folder = posix.dirname(path);
  return session(ctx, async (sftp) => {
    if (input.createFolders && !(await sftp.exists(folder))) await sftp.mkdir(folder, true);
    if (input.direct) await sftp.put(bytes, path);
    else {
      const part = posix.join(folder, `.${posix.basename(path)}.${randomUUID().slice(0, 8)}.part`);
      try {
        await sftp.put(bytes, part);
        await replace(sftp, part, path);
      } catch (e) {
        await sftp.delete(part, true).catch(() => {});
        throw e;
      }
    }
    return { key: input.key, size: bytes.length };
  });
}
