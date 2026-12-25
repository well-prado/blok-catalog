// virustotal/scan-file@1: Uploads a file of up to 32 MB to be scanned; get-analysis answers the verdicts. The file
// becomes public.
import { call, fail, type Ctx } from "../lib/client.ts";
import { createHash } from "node:crypto";

type Input = { filename: string; contentBase64: string; password?: string };
type Output = { analysisId: string; sha256: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const bytes = Buffer.from(input.contentBase64, "base64");
  if (bytes.length > 32 * 1024 * 1024) throw fail("invalid_input", "the file is over 32 MB");
  const form = new FormData();
  form.append("file", new Blob([bytes]), input.filename);
  if (input.password) form.append("password", input.password);
  const { data } = await call(ctx, "POST", "/files", { body: form });
  return { analysisId: data.data.id, sha256: createHash("sha256").update(bytes).digest("hex") };
}
