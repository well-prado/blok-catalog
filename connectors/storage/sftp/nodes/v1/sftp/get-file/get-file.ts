// sftp/get-file@1: reads one file, up to 5 MB.
import { MAX_BYTES, fail, pathOf, session, type Ctx } from "../lib/sftp.ts";

type Input = { key: string; as?: "text" | "base64" };
type Output = { key: string; contentBase64: string; text?: string; size: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = pathOf(ctx, input.key);
  return session(ctx, async (sftp) => {
    const stat = await sftp.stat(path);
    if (!stat.isFile) throw fail("invalid_input", `"${input.key}" is not a file`);
    if (stat.size > MAX_BYTES) throw fail("sftp_too_large", `the file has ${stat.size} bytes; the most is ${MAX_BYTES}`);
    const bytes = (await sftp.get(path)) as Buffer;
    return {
      key: input.key, contentBase64: bytes.toString("base64"), size: bytes.length,
      ...(input.as === "text" ? { text: bytes.toString("utf8") } : {}),
    };
  });
}
